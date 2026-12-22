import * as api from "./base";

export async function verifySmtp(data) {
	return await api.post({
		url: "/notifications/smtp/verify",
		data,
	});
}
