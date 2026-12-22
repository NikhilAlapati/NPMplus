import * as api from "./base";

export async function getNotificationStatus() {
	return await api.get({
		url: "/notifications/status",
	});
}
