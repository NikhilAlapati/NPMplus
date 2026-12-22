import express from "express";
import internalEmail from "../internal/email.js";
import errs from "../lib/error.js";
import jwtdecode from "../lib/express/jwt-decode.js";
import apiValidator from "../lib/validator/api.js";
import { getValidationSchema } from "../schema/index.js";

const router = express.Router({
	caseSensitive: true,
	strict: true,
	mergeParams: true,
});

/**
 * /api/notifications
 */
router
	.route("/status")

	/**
	 * GET /api/notifications/status
	 *
	 * Whether outgoing email is configured, for any logged in user
	 */
	.get(jwtdecode(), async (_, res) => {
		const config = await internalEmail.getSmtpConfig();
		res.status(200).send({
			configured: Boolean(config.host),
			enabled: config.source === "env" ? true : Boolean(config.npmplus_enabled),
		});
	});

/**
 * SMTP configuration
 *
 * /api/notifications/smtp
 */
router
	.route("/smtp")
	.all(jwtdecode())

	/**
	 * GET /api/notifications/smtp
	 *
	 * Retrieve the SMTP configuration, without the password
	 */
	.get(async (_, res) => {
		res.locals.access.canAdmin();
		res.status(200).send(await internalEmail.getPublicConfig());
	})

	/**
	 * PUT /api/notifications/smtp
	 *
	 * Update the SMTP configuration, an omitted password keeps the stored one
	 */
	.put(async (req, res) => {
		res.locals.access.canAdmin();
		const payload = apiValidator(getValidationSchema("/notifications/smtp", "put"), req.body);
		const result = await internalEmail.updateSmtpConfig(payload);
		res.status(200).send(result);
	});

/**
 * SMTP configuration
 *
 * /api/notifications/smtp/verify
 */
router
	.route("/smtp/verify")
	.all(jwtdecode())

	/**
	 * POST /api/notifications/smtp/verify
	 *
	 * Verify the SMTP connection, optionally with a candidate configuration and an
	 * address to send a test email to. Omitted fields fall back to the saved
	 * configuration, an empty password clears it.
	 */
	.post(async (req, res) => {
		res.locals.access.canAdmin();
		const payload = apiValidator(getValidationSchema("/notifications/smtp/verify", "post"), req.body);

		try {
			await internalEmail.verifyConnection(payload);
			if (payload.email) await internalEmail.sendTest(payload, payload.email);
		} catch (err) {
			if (err instanceof errs.ValidationError) throw err;
			throw new errs.ValidationError(`SMTP verification failed: ${err.message}`, undefined, { cause: err });
		}

		res.status(200).send(true);
	});

export default router;
