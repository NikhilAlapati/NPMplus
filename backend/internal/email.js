import { Liquid } from "liquidjs";
import nodemailer from "nodemailer";
import errs from "../lib/error.js";
import secret from "../lib/secret.js";
import { email as logger } from "../logger.js";
import smtpModel from "../models/npmplus_smtp.js";
import userModel from "../models/user.js";

/**
 * Email notification events.
 *
 * self    - the affected user is a recipient
 * admins  - all admins are recipients
 * owner   - the owner of the affected object (e.g. a certificate) is a recipient
 * forced  - can not be disabled by users
 * default - enabled when the user has no stored preference
 */
const EVENTS = {
	login_success: { self: true, admins: false, owner: false, forced: false, default: false },
	login_failed: { self: true, admins: true, owner: false, forced: false, default: true, aggregate: true },
	password_changed: { self: true, admins: false, owner: false, forced: true, default: true },
	mfa_changed: { self: true, admins: false, owner: false, forced: true, default: true },
	sessions_revoked: { self: true, admins: false, owner: false, forced: true, default: true },
	account_updated: { self: true, admins: true, owner: false, forced: false, default: true },
	cert_renew_failed: { self: false, admins: true, owner: true, forced: false, default: true },
	cert_expiring_soon: { self: false, admins: true, owner: true, forced: false, default: true },
	user_created: { self: false, admins: true, owner: false, forced: false, default: true },
	user_deleted: { self: false, admins: true, owner: false, forced: false, default: true },
	new_version_available: { self: false, admins: true, owner: false, forced: false, default: false },
};

const securities = ["none", "starttls", "tls"];
const truthyPattern = /^(?:1|true|yes|on)$/iu;

// Failed sign-ins are summarized at most once per user per window, so a brute force
// attempt can not be turned into a mail bomb.
const loginFailWindow = 15 * 60 * 1000;
const loginFailures = new Map(); // user_id -> { count, ips: Set, lastSentAt }

// Certificates are warned about at most once per expiry date, and failed renewals
// of the periodic timer are reported at most once per expiry date as well
const expiringWarned = new Map(); // certificate_id -> expires_on
const renewFailedWarned = new Map(); // certificate_id -> expires_on

// Generic throttle: at most one email per event and recipient within this period
const throttlePeriod = 60 * 1000;
const throttled = new Map(); // `${recipient_id}:${event}` -> timestamp

const renderHtmlEngine = new Liquid({
	root: `${import.meta.dirname}/../templates/email/`,
	outputEscape: "escape",
});
const renderTextEngine = new Liquid({
	root: `${import.meta.dirname}/../templates/email/`,
});

let cachedTransporter = null;
let cachedFingerprint = "";

const truthy = (v) => truthyPattern.test((v || "").trim());

/**
 * SMTP configuration taken from the environment, used when nothing is configured in the UI.
 * @returns {Object}
 */
const envConfig = () => ({
	host: process.env.SMTP_HOST || "",
	port: Number.parseInt(process.env.SMTP_PORT, 10) || 587,
	security: securities.includes(process.env.SMTP_SECURITY) ? process.env.SMTP_SECURITY : "starttls",
	username: process.env.SMTP_USERNAME || "",
	password: process.env.SMTP_PASSWORD || "",
	from_name: process.env.SMTP_FROM_NAME || "NPMplus",
	from_email: process.env.SMTP_FROM_EMAIL || "",
	npmplus_allow_untrusted: truthy(process.env.SMTP_ALLOW_UNTRUSTED),
	npmplus_enabled: true,
});

/**
 * Returns the effective SMTP configuration. The database configuration wins when a host is
 * configured, the environment is used as a fallback, mostly useful for headless setups.
 *
 * @returns {Promise<Object>} the configuration including `source`: "db", "env" or "none"
 */
const getSmtpConfig = async () => {
	let row = await smtpModel.query().findById(1);
	if (!row) row = await smtpModel.query().insertAndFetch({ id: 1 });

	if (row.host) {
		return { ...row, password: (await secret.decrypt(row.password)) ?? "", source: "db" };
	}

	const env = envConfig();
	if (env.host) return { ...env, source: "env" };

	return { ...row, password: "", source: "none" };
};

/**
 * @param   {Object}  config
 * @returns {Object}  nodemailer transport options
 */
const transportOptions = (config) => ({
	host: config.host,
	port: config.port,
	secure: config.security === "tls",
	requireTLS: config.security === "starttls",
	ignoreTLS: config.security === "none",
	tls: { rejectUnauthorized: !config.npmplus_allow_untrusted },
	auth: config.username ? { user: config.username, pass: config.password } : undefined,
	connectionTimeout: 10_000,
	greetingTimeout: 10_000,
	socketTimeout: 30_000,
});

/**
 * Returns a transporter for the current configuration, reusing a cached one when the
 * configuration did not change.
 *
 * @returns {Promise<{transporter: Object, config: Object} | null>} null when not configured
 */
const getTransporter = async () => {
	const config = await getSmtpConfig();
	if (!config.host || !config.npmplus_enabled) return null;

	const fingerprint = JSON.stringify([
		config.host,
		config.port,
		config.security,
		config.username,
		config.password,
		config.npmplus_allow_untrusted,
	]);

	if (cachedTransporter && fingerprint === cachedFingerprint) return { transporter: cachedTransporter, config };

	if (cachedTransporter) cachedTransporter.close();
	cachedTransporter = nodemailer.createTransport(transportOptions(config));
	cachedFingerprint = fingerprint;
	return { transporter: cachedTransporter, config };
};

/**
 * @param   {Object}  user
 * @returns {String}  a "Name <address>" style or plain address from value
 */
const fromAddress = (config) => {
	const address = config.from_email || config.username || "npmplus@localhost";
	if (!config.from_name) return address;
	return { name: config.from_name, address };
};

/**
 * @param   {Object}  context
 * @param   {Object}  context.user     user row
 * @param   {Number}  context.userId   user id
 * @param   {String}  context.email    user email
 * @returns {Promise<Object|null>} the resolved user row or null
 */
const resolveUser = ({ user, userId, email }) => {
	if (user?.id) return Promise.resolve(user);
	if (userId) return userModel.query().findById(userId);
	if (email) return userModel.query().where("email", email.toLowerCase()).first();
	return Promise.resolve(null);
};

/**
 * Resolves the recipients of an event from the context and the notification preferences
 * of each candidate user.
 *
 * @param   {String}  event
 * @param   {Object}  context
 * @returns {Promise<Array>} user rows
 */
const resolveRecipients = async (event, context) => {
	const def = EVENTS[event];
	const recipients = new Map();

	const add = (user) => {
		if (!user?.email) return;
		const enabled = def.forced || (user.npmplus_notifications?.[event] ?? def.default);
		if (enabled) recipients.set(user.id, user);
	};

	if (def.self) add(await resolveUser(context));
	if (def.owner && context.ownerUserId) add(await resolveUser({ userId: context.ownerUserId }));
	if (def.admins) {
		const users = await userModel.query();
		for (const user of users) {
			if (user.npmplus_is_admin && !user.is_disabled) add(user);
		}
	}

	return [...recipients.values()];
};

/**
 * Builds the subject and template data for an event.
 *
 * @param   {String} event
 * @param   {Object} context
 * @returns {Object} { subject, data }
 */
const buildMessage = (event, context) => {
	const at = new Date().toISOString();
	const user = context.user;
	const userName = user?.name || user?.email || "";
	const footer = "You are receiving this email because of your NPMplus notification preferences.";

	let subject;
	const data = { rows: [], footer };

	switch (event) {
		case "login_success":
			subject = `New sign-in for ${userName}`;
			data.title = "New sign-in";
			data.rows.push(
				{ label: "User", value: userName },
				{ label: "IP address", value: context.ip || "unknown" },
				{ label: "Time", value: at },
			);
			break;
		case "login_failed":
			subject = `${context.count === 1 ? "Failed sign-in attempt" : `${context.count} failed sign-in attempts`} for ${userName}`;
			data.title = "Failed sign-in attempts";
			data.rows.push(
				{ label: "User", value: userName },
				{ label: "Failed attempts", value: String(context.count) },
				{ label: "IP addresses", value: (context.ips || []).join(", ") || "unknown" },
				{ label: "Time", value: at },
			);
			break;
		case "password_changed":
			subject = `Password changed for ${userName}`;
			data.title = "Password changed";
			data.rows.push({ label: "User", value: userName }, { label: "Time", value: at });
			break;
		case "mfa_changed":
			subject = `Two-factor authentication changed for ${userName}`;
			data.title = "Two-factor authentication changed";
			data.rows.push(
				{ label: "User", value: userName },
				{ label: "Change", value: context.action },
				{ label: "Time", value: at },
			);
			break;
		case "sessions_revoked":
			subject = `Sessions revoked for ${userName}`;
			data.title = "Sessions revoked";
			data.rows.push({ label: "User", value: userName }, { label: "Time", value: at });
			break;
		case "account_updated":
			subject = `Account updated: ${userName}`;
			data.title = "Account updated";
			data.rows.push(
				{ label: "User", value: userName },
				{ label: "Changed by", value: context.by || "unknown" },
				{ label: "Disabled", value: context.disabled ? "yes" : "no" },
				{ label: "Administrator", value: context.admin ? "yes" : "no" },
				{ label: "Time", value: at },
			);
			break;
		case "cert_renew_failed":
			subject = `TLS certificate renewal failed: ${context.nice_name}`;
			data.title = "TLS certificate renewal failed";
			data.rows.push(
				{ label: "Domains", value: context.nice_name },
				{ label: "Expires", value: context.expires_on },
				{ label: "Error", value: (context.error || "unknown").slice(0, 500) },
				{ label: "Time", value: at },
			);
			break;
		case "cert_expiring_soon":
			subject = `TLS certificate expiring soon: ${context.nice_name}`;
			data.title = "TLS certificate expiring soon";
			data.rows.push(
				{ label: "Domains", value: context.nice_name },
				{ label: "Expires", value: `${context.expires_on} (${context.when})` },
				{ label: "Time", value: at },
			);
			break;
		case "user_created":
			subject = `New user: ${userName}`;
			data.title = "New user created";
			data.rows.push(
				{ label: "User", value: userName },
				{ label: "Email", value: user?.email || "" },
				{ label: "Created by", value: context.by || "unknown" },
				{ label: "Time", value: at },
			);
			break;
		case "user_deleted":
			subject = `User deleted: ${userName}`;
			data.title = "User deleted";
			data.rows.push(
				{ label: "User", value: userName },
				{ label: "Email", value: user?.email || "" },
				{ label: "Deleted by", value: context.by || "unknown" },
				{ label: "Time", value: at },
			);
			break;
		case "new_version_available":
			subject = `NPMplus ${context.latest} is available`;
			data.title = "New version available";
			data.rows.push(
				{ label: "Current version", value: context.current },
				{ label: "Latest version", value: context.latest },
				{ label: "Time", value: at },
			);
			break;
		default:
			throw new errs.InternalValidationError(`Unknown email event: ${event}`);
	}

	return { subject, data };
};

/**
 * Sends a rendered notification to the given recipients.
 *
 * @param   {Array}   recipients  user rows
 * @param   {String}  subject
 * @param   {Object}  data        template data
 * @returns {Promise}
 */
const sendMessage = async (recipients, subject, data) => {
	const entry = await getTransporter();
	if (!entry) {
		logger.debug("SMTP is not configured, skipping email");
		return;
	}

	const html = await renderHtmlEngine.renderFile("notification.html.liquid", data);
	const text = await renderTextEngine.renderFile("notification.text.liquid", data);

	await entry.transporter.sendMail({
		from: fromAddress(entry.config),
		to: recipients.map((r) => r.email),
		subject,
		text,
		html,
	});
	logger.info(`Sent "${subject}" to ${recipients.length} recipient(s)`);
};

/**
 * Sends an event email to everyone who opted in. Errors are logged and swallowed, email
 * must never break the operation that triggered it.
 *
 * @param   {String} event
 * @param   {Object} context
 * @returns {Promise}
 */
const notify = async (event, context) => {
	try {
		const def = EVENTS[event];
		if (!def) throw new errs.InternalValidationError(`Unknown email event: ${event}`);

		// Resolve the affected user when only an id or email is known
		if (!context.user) {
			context.user = await resolveUser(context);
		}

		// Resolve the acting user when only an id is known
		if (context.byUserId && !context.by) {
			const actor = await userModel.query().findById(context.byUserId);
			context.by = actor?.name || "unknown";
		}

		let recipients = await resolveRecipients(event, context);
		if (recipients.length === 0) return;

		// Per recipient throttle, except for aggregated events which handle their own pacing
		if (!def.aggregate) {
			const now = Date.now();
			const sendTo = [];
			for (const recipient of recipients) {
				const key = `${recipient.id}:${event}`;
				if ((throttled.get(key) || 0) > now) continue; // still throttled
				throttled.set(key, now + throttlePeriod);
				sendTo.push(recipient);
			}
			if (sendTo.length === 0) return;
			recipients = sendTo;
		}

		const { subject, data } = buildMessage(event, context);
		await sendMessage(recipients, subject, data);
	} catch (err) {
		logger.error(`Could not send "${event}" email: ${err.message}`);
	}
};

/**
 * Wraps notify as fire and forget, so callers never need to await or catch anything.
 *
 * @param   {String} event
 * @param   {Object} context
 */
const fire = (event, context) => {
	void notify(event, context);
};

/**
 * Merges overrides on top of the saved configuration, dropping empty override values.
 * An empty override password explicitly clears the password.
 *
 * @param   {Object}  [overrides]
 * @returns {Promise<Object>} the effective configuration, including the password
 */
const effectiveConfig = async (overrides = {}) => {
	const saved = await getSmtpConfig();
	const config = {
		...saved,
		...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined && v !== "")),
	};
	if (overrides.password === "") config.password = "";
	return config;
};

const internalEmail = {
	EVENTS,

	getSmtpConfig,

	/**
	 * The SMTP configuration as shown to administrators, without the password itself.
	 *
	 * @returns {Promise<Object>}
	 */
	getPublicConfig: async () => {
		const config = await getSmtpConfig();
		return {
			id: 1,
			enabled: Boolean(config.npmplus_enabled),
			host: config.host || "",
			port: config.port,
			security: config.security,
			username: config.username || "",
			has_password: Boolean(config.password),
			from_name: config.from_name || "",
			from_email: config.from_email || "",
			npmplus_allow_untrusted: Boolean(config.npmplus_allow_untrusted),
			source: config.source,
		};
	},

	/**
	 * Updates the stored SMTP configuration. An omitted password keeps the stored one,
	 * an empty password clears it. Passwords are encrypted at rest.
	 *
	 * @param   {Object}  data
	 * @returns {Promise<Object>} the public configuration
	 */
	updateSmtpConfig: async (data) => {
		let row = await smtpModel.query().findById(1);
		if (!row) row = await smtpModel.query().insertAndFetch({ id: 1 });

		const { enabled, password, ...rest } = data;
		const patch = { ...rest };
		if (enabled !== undefined) patch.npmplus_enabled = enabled;
		if (password !== undefined) {
			patch.password = password === "" ? "" : await secret.encrypt(password);
		}

		await smtpModel.query().patch(patch).where("id", 1);
		return internalEmail.getPublicConfig();
	},

	/**
	 * Verifies connectivity, optionally against a candidate configuration instead of the
	 * saved one. Missing candidate fields fall back to the saved configuration.
	 *
	 * @param   {Object}  [overrides]
	 * @returns {Promise<Object>} the effective configuration, without the password
	 */
	verifyConnection: async (overrides = {}) => {
		const config = await effectiveConfig(overrides);
		if (!config.host) throw new errs.ValidationError("SMTP is not configured");

		const transporter = nodemailer.createTransport(transportOptions(config));
		try {
			await transporter.verify();
		} finally {
			transporter.close();
		}
		return { ...config, password: undefined };
	},

	/**
	 * Sends a test email with the given (or saved) configuration.
	 *
	 * @param   {Object} overrides  configuration overrides, as accepted by verifyConnection
	 * @param   {String} to
	 * @returns {Promise}
	 */
	sendTest: async (overrides, to) => {
		const config = await effectiveConfig(overrides);
		if (!config.host) throw new errs.ValidationError("SMTP is not configured");

		const transporter = nodemailer.createTransport(transportOptions(config));
		const data = {
			title: "Test email",
			rows: [{ label: "Time", value: new Date().toISOString() }],
			footer: "If you received this email, outgoing email is configured correctly.",
		};
		try {
			await transporter.sendMail({
				from: fromAddress(config),
				to,
				subject: "NPMplus test email",
				text: await renderTextEngine.renderFile("notification.text.liquid", data),
				html: await renderHtmlEngine.renderFile("notification.html.liquid", data),
			});
		} finally {
			transporter.close();
		}
	},

	notifyLoginSuccess: ({ user, userId, email, ip }) => fire("login_success", { user, userId, email, ip }),

	/**
	 * Records a failed sign-in and sends a summary at most once per user per window.
	 * Sign-ins for unknown users are ignored to prevent user enumeration.
	 */
	notifyLoginFailed: async ({ user, userId, email, ip }) => {
		try {
			const recipient = await resolveUser({ user, userId, email });
			if (!recipient) return;

			const entry = loginFailures.get(recipient.id) || { count: 0, ips: new Set(), lastSentAt: 0 };
			const now = Date.now();

			if (entry.lastSentAt && now - entry.lastSentAt < loginFailWindow) {
				entry.count += 1;
				if (ip) entry.ips.add(ip);
				loginFailures.set(recipient.id, entry);
				return;
			}

			const count = entry.count + 1;
			const ips = [...entry.ips, ...(ip ? [ip] : [])];
			loginFailures.set(recipient.id, { count: 0, ips: new Set(), lastSentAt: now });
			await notify("login_failed", { user: recipient, count, ips, ip });
		} catch (err) {
			logger.error(`Could not send login_failed email: ${err.message}`);
		}
	},

	notifyPasswordChanged: ({ user, userId, ip }) => fire("password_changed", { user, userId, ip }),

	/**
	 * @param {Object} data
	 * @param {String} data.action - "enabled", "disabled", "reset by an administrator" or "backup codes regenerated"
	 */
	notifyMfaChanged: ({ user, userId, action }) => fire("mfa_changed", { user, userId, action }),

	notifySessionsRevoked: ({ user, userId, ip }) => fire("sessions_revoked", { user, userId, ip }),

	notifyAccountUpdated: ({ user, userId, byUserId, disabled, admin }) =>
		fire("account_updated", { user, userId, byUserId, disabled, admin }),

	notifyCertRenewFailed: ({ certificate, error, dedupe = true }) => {
		if (dedupe && renewFailedWarned.get(certificate.id) === certificate.expires_on) return;
		renewFailedWarned.set(certificate.id, certificate.expires_on);
		fire("cert_renew_failed", {
			ownerUserId: certificate.owner_user_id,
			nice_name: certificate.nice_name,
			expires_on: certificate.expires_on,
			error,
		});
	},

	/**
	 * Warns about a certificate nearing expiry, at most once per expiry date.
	 */
	notifyCertExpiringSoon: ({ certificate }) => {
		if (expiringWarned.get(certificate.id) === certificate.expires_on) return;
		expiringWarned.set(certificate.id, certificate.expires_on);
		const days = Math.floor((new Date(`${certificate.expires_on.replace(" ", "T")}Z`) - Date.now()) / 86_400_000);
		fire("cert_expiring_soon", {
			ownerUserId: certificate.owner_user_id,
			nice_name: certificate.nice_name,
			expires_on: certificate.expires_on,
			when: days > 0 ? `in ${days} days` : "already expired",
		});
	},

	notifyUserCreated: ({ user, byUserId }) => fire("user_created", { user, byUserId }),
	notifyUserDeleted: ({ user, byUserId }) => fire("user_deleted", { user, byUserId }),
	notifyNewVersion: ({ current, latest }) => fire("new_version_available", { current, latest }),
};

export default internalEmail;
