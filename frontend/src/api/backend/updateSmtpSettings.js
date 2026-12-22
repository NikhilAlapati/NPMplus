import * as api from "./base";

export async function updateSmtpSettings(data) {
	return await api.put({
		url: "/notifications/smtp",
		data,
	});
}
