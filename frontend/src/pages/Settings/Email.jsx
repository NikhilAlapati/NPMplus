import { ErrorMessage, Field, Form, Formik } from "formik";
import { useState } from "react";
import { Alert, Button, Loading } from "src/components";
import { verifySmtp } from "src/api/backend";
import { useSetSmtpSettings, useSmtpSettings } from "src/hooks";
import { intl, T } from "src/locale";
import { validateEmail, validateNumber, validateString } from "src/modules/Validations";
import { showObjectSuccess, showError, showSuccess } from "src/notifications";

export default function Email() {
	const { data, isPending, error } = useSmtpSettings();
	const { mutateAsync: setSmtpSettings } = useSetSmtpSettings();
	const [errorMsg, setErrorMsg] = useState(null);
	const [testEmail, setTestEmail] = useState("");
	const [isTesting, setIsTesting] = useState(false);

	const buildPayload = (values) => ({
		enabled: values.enabled,
		host: values.host,
		port: values.port,
		security: values.security,
		username: values.username,
		password: values.password || undefined,
		fromName: values.fromName,
		fromEmail: values.fromEmail,
		npmplusAllowUntrusted: values.npmplusAllowUntrusted,
	});

	const onSubmit = async (values) => {
		setErrorMsg(null);

		try {
			await setSmtpSettings(buildPayload(values));
			showObjectSuccess("setting", "saved");
		} catch (err) {
			setErrorMsg(<T id={err.message} />);
		}
	};

	const onTest = async (values) => {
		if (isTesting) return;
		setIsTesting(true);
		setErrorMsg(null);

		try {
			await verifySmtp({ ...buildPayload(values), email: testEmail || undefined });
			showSuccess(<T id="settings.email.test-sent" />);
		} catch (err) {
			showError(<T id={err.message} />);
		} finally {
			setIsTesting(false);
		}
	};

	if (error) {
		return (
			<div className="card-body">
				<div className="mb-3">
					<Alert variant="danger">{error.message}</Alert>
				</div>
			</div>
		);
	}

	if (isPending) {
		return (
			<div className="card-body">
				<div className="mb-3">
					<Loading noLogo />
				</div>
			</div>
		);
	}

	return (
		<Formik
			initialValues={{
				enabled: data?.enabled,
				host: data?.host || "",
				port: data?.port || 587,
				security: data?.security || "starttls",
				username: data?.username || "",
				password: "",
				fromName: data?.fromName || "",
				fromEmail: data?.fromEmail || "",
				npmplusAllowUntrusted: data?.npmplusAllowUntrusted || false,
			}}
			onSubmit={onSubmit}
		>
			{({ values }) => (
				<Form>
					<div className="card-body">
						{errorMsg && (
							<Alert variant="danger" onClose={() => setErrorMsg(null)} dismissible>
								{errorMsg}
							</Alert>
						)}

						{data?.source === "env" && (
							<Alert variant="info" className="mb-3">
								<T id="settings.email.env-warning" />
							</Alert>
						)}

						<div className="mb-3">
							<label className="row cursor-pointer" htmlFor="enabled">
								<span className="col">
									<T id="settings.email.enabled" />
									<span className="text-secondary d-block small">
										<T id="settings.email.enabled-hint" />
									</span>
								</span>
								<span className="col-auto">
									<Field name="enabled" type="checkbox">
										{({ field }) => (
											<span className="form-check form-check-single form-switch">
												<input {...field} id="enabled" className="form-check-input" type="checkbox" />
											</span>
										)}
									</Field>
								</span>
							</label>
						</div>

						<div className="row g-3">
							<div className="col-md-6">
								<Field name="host" validate={(value) => validateString(value, 0, 255)}>
									{({ field, meta }) => (
										<div className="form-floating mb-3">
											<input
												id="host"
												className={`form-control ${meta.touched && meta.error ? "is-invalid" : ""}`}
												placeholder="smtp.example.com"
												{...field}
											/>
											<label htmlFor="host">
												<T id="settings.email.host" />
											</label>
											<ErrorMessage name="host" component="div" className="invalid-feedback" />
										</div>
									)}
								</Field>
							</div>
							<div className="col-md-3">
								<Field name="port" validate={(value) => validateNumber(value, 65535)}>
									{({ field, meta }) => (
										<div className="form-floating mb-3">
											<input
												id="port"
												type="number"
												className={`form-control ${meta.touched && meta.error ? "is-invalid" : ""}`}
												placeholder="587"
												{...field}
											/>
											<label htmlFor="port">
												<T id="settings.email.port" />
											</label>
											<ErrorMessage name="port" component="div" className="invalid-feedback" />
										</div>
									)}
								</Field>
							</div>
							<div className="col-md-3">
								<Field name="security">
									{({ field }) => (
										<div className="form-floating mb-3">
											<select id="security" className="form-select" {...field}>
												<option value="none">
													<T id="settings.email.security.none" />
												</option>
												<option value="starttls">
													<T id="settings.email.security.starttls" />
												</option>
												<option value="tls">
													<T id="settings.email.security.tls" />
												</option>
											</select>
											<label htmlFor="security">
												<T id="settings.email.security" />
											</label>
										</div>
									)}
								</Field>
							</div>
						</div>

						<div className="row g-3">
							<div className="col-md-6">
								<Field name="username" validate={(value) => validateString(value, 0, 255)}>
									{({ field }) => (
										<div className="form-floating mb-3">
											<input id="username" autoComplete="off" className="form-control" placeholder="" {...field} />
											<label htmlFor="username">
												<T id="settings.email.username" />
											</label>
										</div>
									)}
								</Field>
							</div>
							<div className="col-md-6">
								<Field name="password" validate={(value) => validateString(value, 0, 1024)}>
									{({ field }) => (
										<div className="form-floating mb-3">
											<input
												id="password"
												type="password"
												autoComplete="new-password"
												className="form-control"
												placeholder={data?.hasPassword ? "••••••••" : ""}
												{...field}
											/>
											<label htmlFor="password">
												<T id="settings.email.password" />
											</label>
										</div>
									)}
								</Field>
							</div>
						</div>

						<div className="row g-3">
							<div className="col-md-6">
								<Field name="fromName" validate={(value) => validateString(value, 0, 255)}>
									{({ field }) => (
										<div className="form-floating mb-3">
											<input id="fromName" className="form-control" placeholder="NPMplus" {...field} />
											<label htmlFor="fromName">
												<T id="settings.email.from-name" />
											</label>
										</div>
									)}
								</Field>
							</div>
							<div className="col-md-6">
								<Field name="fromEmail" validate={validateEmail}>
									{({ field, meta }) => (
										<div className="form-floating mb-3">
											<input
												id="fromEmail"
												type="email"
												className={`form-control ${meta.touched && meta.error ? "is-invalid" : ""}`}
												placeholder="npmplus@example.com"
												{...field}
											/>
											<label htmlFor="fromEmail">
												<T id="settings.email.from-email" />
											</label>
											<ErrorMessage name="fromEmail" component="div" className="invalid-feedback" />
										</div>
									)}
								</Field>
							</div>
						</div>

						<div className="mb-3">
							<label className="row cursor-pointer" htmlFor="npmplusAllowUntrusted">
								<span className="col">
									<T id="settings.email.allow-untrusted" />
									<span className="text-secondary d-block small">
										<T id="settings.email.allow-untrusted-hint" />
									</span>
								</span>
								<span className="col-auto">
									<Field name="npmplusAllowUntrusted" type="checkbox">
										{({ field }) => (
											<span className="form-check form-check-single form-switch">
												<input
													{...field}
													id="npmplusAllowUntrusted"
													className="form-check-input"
													type="checkbox"
												/>
											</span>
										)}
									</Field>
								</span>
							</label>
						</div>
					</div>

					<div className="card-footer">
						<div className="row align-items-center g-3">
							<div className="col">
								<div className="input-group">
									<input
										type="email"
										className="form-control w-auto"
										placeholder={intl.formatMessage({ id: "settings.email.test-address" })}
										value={testEmail}
										onChange={(e) => setTestEmail(e.target.value)}
									/>
									<Button variant="outline" isSubmitting={isTesting} disabled={isTesting} onClick={() => onTest(values)}>
										<T id="settings.email.send-test" />
									</Button>
								</div>
							</div>
							<div className="col-auto">
								<Button type="submit" className="ms-auto btn-orange">
									<T id="save" />
								</Button>
							</div>
						</div>
					</div>
				</Form>
			)}
		</Formik>
	);
}
