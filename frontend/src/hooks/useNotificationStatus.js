import { useQuery } from "@tanstack/react-query";
import { getNotificationStatus } from "src/api/backend";

const useNotificationStatus = () => {
	return useQuery({
		queryKey: ["notification-status"],
		queryFn: () => getNotificationStatus(),
		staleTime: 60 * 1000, // 1 minute
	});
};

export { useNotificationStatus };
