import * as api from "./base";

export async function getSmtpSettings() {
	return await api.get({
		url: "/notifications/smtp",
	});
}
