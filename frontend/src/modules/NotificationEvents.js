/**
 * Email notification events, mirroring the event catalog of the backend (internal/email.js).
 *
 * group     - grouping in the user interface
 * forced    - can not be disabled by users
 * adminOnly - only shown for admins
 * default   - used when the user has no stored preference
 */
const notificationEvents = [
	{ key: "loginSuccess", group: "security", forced: false, adminOnly: false, default: false },
	{ key: "loginFailed", group: "security", forced: false, adminOnly: false, default: true },
	{ key: "passwordChanged", group: "security", forced: true, adminOnly: false, default: true },
	{ key: "mfaChanged", group: "security", forced: true, adminOnly: false, default: true },
	{ key: "sessionsRevoked", group: "security", forced: true, adminOnly: false, default: true },
	{ key: "accountUpdated", group: "security", forced: false, adminOnly: false, default: true },
	{ key: "certRenewFailed", group: "certificates", forced: false, adminOnly: false, default: true },
	{ key: "certExpiringSoon", group: "certificates", forced: false, adminOnly: false, default: true },
	{ key: "userCreated", group: "administrative", forced: false, adminOnly: true, default: true },
	{ key: "userDeleted", group: "administrative", forced: false, adminOnly: true, default: true },
	{ key: "newVersionAvailable", group: "administrative", forced: false, adminOnly: true, default: false },
];

const notificationGroups = [
	{ id: "security", label: "notification.group.security" },
	{ id: "certificates", label: "notification.group.certificates" },
	{ id: "administrative", label: "notification.group.administrative" },
];

/**
 * Builds the notification preferences object for a user, filling missing
 * events with their defaults.
 *
 * @param {Object}  prefs      stored preferences of the user, may be null
 * @param {boolean} isAdmin    whether the user is an admin
 * @returns {Object}
 */
const buildNotificationValues = (prefs, isAdmin) => {
	const values = {};
	for (const event of notificationEvents) {
		if (isAdmin || !event.adminOnly) {
			values[event.key] = prefs?.[event.key] ?? event.default;
		}
	}
	return values;
};

export { buildNotificationValues, notificationEvents, notificationGroups };
