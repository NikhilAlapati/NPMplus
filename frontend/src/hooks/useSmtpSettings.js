import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getSmtpSettings, updateSmtpSettings } from "src/api/backend";

const useSmtpSettings = () => {
	return useQuery({
		queryKey: ["smtp"],
		queryFn: () => getSmtpSettings(),
		staleTime: 60 * 1000, // 1 minute
	});
};

const useSetSmtpSettings = () => {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (values) => updateSmtpSettings(values),
		onSuccess: async () => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["smtp"] }),
				queryClient.invalidateQueries({ queryKey: ["notification-status"] }),
				queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
			]);
		},
	});
};

export { useSetSmtpSettings, useSmtpSettings };
