import { ErrorMessage, Field, Form, Formik } from "formik";
import { useRef, useState } from "react";
import { deleteAvatar, uploadAvatar } from "src/api/backend";
import { Alert, Button, Loading, Modal, showModal } from "src/components";
import { useNotificationStatus, useSetUser, useUser } from "src/hooks";
import { intl, T } from "src/locale";
import { buildNotificationValues, notificationEvents, notificationGroups } from "src/modules/NotificationEvents";
import { validateEmail, validateString } from "src/modules/Validations";
import { showObjectSuccess } from "src/notifications";

const showUserModal = (id) => {
	showModal(UserModal, { id });
};

const UserModal = ({ id, remove, close, formRef }) => {
	const { data, isPending, error } = useUser(id);
	const { data: currentUser, isPending: currentIsPending } = useUser("me");
	const { data: notificationStatus } = useNotificationStatus();
	const { mutateAsync: setUser } = useSetUser();
	const [errorMsg, setErrorMsg] = useState(null);
	const fileInput = useRef(null);

	const changeAvatar = async (fn) => {
		setErrorMsg(null);
		try {
			await fn();
		} catch (err) {
			setErrorMsg(<T id={err.message} />);
		}
	};

	const onSubmit = async (values) => {
		setErrorMsg(null);

		const payload = {
			id: id === "new" ? undefined : id,
			...values,
		};

		if (data?.id === currentUser?.id) {
			// Prevent user from locking themselves out
			delete payload.npmplusIsAdmin;
			delete payload.isDisabled;
		}

		try {
			await setUser(payload);
			showObjectSuccess("user", "saved");
			remove();
		} catch (err) {
			setErrorMsg(<T id={err.message} />);
		}
	};

	return (
		<Modal backdrop="static">
			<Modal.Header>
				<T id={id !== "new" ? "object.edit" : "object.add"} tData={{ object: "user" }} />
			</Modal.Header>
			{error && (
				<Alert variant="danger" className="m-3">
					{error?.message}
				</Alert>
			)}
			{(isPending || currentIsPending) && <Loading noLogo />}
			{data && currentUser && (
				<Formik
					innerRef={formRef}
					initialValues={{
						name: data?.name,
						email: data?.email,
						npmplusIsAdmin: data?.npmplusIsAdmin,
						isDisabled: data?.isDisabled,
						npmplusNotifications: buildNotificationValues(data?.npmplusNotifications, data?.npmplusIsAdmin),
					}}
					onSubmit={onSubmit}
				>
					{({ values }) => (
						<Form>
							<div className="modal-body">
								{errorMsg && (
									<Alert variant="danger" onClose={() => setErrorMsg(null)}>
										{errorMsg}
									</Alert>
								)}
								{id !== "new" && (
									<div className="d-flex align-items-center mb-3">
										<span
											className="avatar avatar-square avatar-lg me-3"
											style={{
												backgroundImage: `url(${data?.avatar || "/images/default-avatar.jpg"})`,
											}}
										/>

										<input
											ref={fileInput}
											type="file"
											accept="image/png,image/jpeg,image/gif,image/webp"
											className="d-none"
											onChange={(e) => {
												const file = e.target.files?.[0];
												void changeAvatar(() => uploadAvatar(id, file));
												e.target.value = "";
											}}
										/>

										<Button className="me-2" onClick={() => fileInput.current?.click()}>
											<T id="avatar.upload" />
										</Button>
										{data?.avatar?.startsWith("/images/avatar/") && (
											<Button
												actionType="danger"
												variant="outline"
												onClick={() => changeAvatar(() => deleteAvatar(id))}
											>
												<T id="avatar.remove" />
											</Button>
										)}
									</div>
								)}
								<div className="mb-3">
									<Field name="name" validate={(value) => validateString(value, 1, 255)}>
										{({ field, meta }) => (
											<div className="form-floating mb-3">
												<input
													id="name"
													autoComplete="off"
													required
													className={`form-control ${meta.touched && meta.error ? "is-invalid" : ""}`}
													placeholder={intl.formatMessage({
														id: "user.full-name",
													})}
													{...field}
												/>

												<label htmlFor="name">
													<T id="user.full-name" />
												</label>
												<ErrorMessage
													name="name"
													component="div"
													className="invalid-feedback"
												/>
											</div>
										)}
									</Field>
								</div>
								<div className="mb-3">
									<Field name="email" validate={validateEmail}>
										{({ field, meta }) => (
											<div className="form-floating mb-3">
												<input
													id="email"
													type="email"
													autoComplete="off"
													required
													className={`form-control ${meta.touched && meta.error ? "is-invalid" : ""}`}
													placeholder={intl.formatMessage({
														id: "email-address",
													})}
													{...field}
												/>

												<label htmlFor="email">
													<T id="email-address" />
												</label>
												<ErrorMessage
													name="email"
													component="div"
													className="invalid-feedback"
												/>
											</div>
										)}
									</Field>
								</div>
								{id !== "new" && (
									<div className="my-3">
										<h4 className="py-2">
											<T id="user.email-notifications" />
										</h4>
										{notificationStatus && !notificationStatus.configured && (
											<Alert variant="info" className="mb-3">
												<T id="notification.not-configured" />
											</Alert>
										)}
										{notificationGroups.map((group) => {
											const events = notificationEvents.filter(
												(event) =>
													event.group === group.id &&
													(!event.adminOnly || values.npmplusIsAdmin),
											);
											if (events.length === 0) return null;
											return (
												<div key={group.id}>
													<h5 className="py-1 mb-1 text-secondary">
														<T id={group.label} />
													</h5>
													<div className="divide-y mb-3">
														{events.map((event) => (
															<div key={event.key}>
																<label
																	className="row cursor-pointer"
																	htmlFor={`notification-${event.key}`}
																>
																	<span className="col">
																		<T id={`notification.${event.key}`} />
																		<span className="text-secondary d-block small">
																			<T id={`notification.${event.key}-hint`} />
																		</span>
																	</span>
																	<span className="col-auto">
																		<Field
																			name={`npmplusNotifications.${event.key}`}
																			type="checkbox"
																		>
																			{({ field }) => (
																				<span className="form-check form-check-single form-switch">
																					<input
																						{...field}
																						id={`notification-${event.key}`}
																						className="form-check-input"
																						type="checkbox"
																						disabled={event.forced}
																					/>
																				</span>
																			)}
																		</Field>
																	</span>
																</label>
															</div>
														))}
													</div>
												</div>
											);
										})}
									</div>
								)}
								{currentUser?.id !== data?.id ? (
									<div className="my-3">
										<h4 className="py-2">
											<T id="options" />
										</h4>
										<div className="divide-y">
											<div>
												<label className="row cursor-pointer" htmlFor="npmplusIsAdmin">
													<span className="col">
														<T id="role.admin" />
													</span>
													<span className="col-auto">
														<Field name="npmplusIsAdmin" type="checkbox">
															{({ field }) => (
																<span className="form-check form-check-single form-switch">
																	<input
																		{...field}
																		id="npmplusIsAdmin"
																		className="form-check-input"
																		type="checkbox"
																	/>
																</span>
															)}
														</Field>
													</span>
												</label>
											</div>
											<div>
												<label className="row cursor-pointer" htmlFor="isDisabled">
													<span className="col">
														<T id="disabled" />
													</span>
													<span className="col-auto">
														<Field name="isDisabled" type="checkbox">
															{({ field }) => (
																<span className="form-check form-check-single form-switch">
																	<input
																		{...field}
																		id="isDisabled"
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
									</div>
								) : null}
							</div>
							<div className="modal-footer">
								<Button onClick={close}>
									<T id="cancel" />
								</Button>
								<Button type="submit" className="ms-auto btn-orange">
									<T id="save" />
								</Button>
							</div>
						</Form>
					)}
				</Formik>
			)}
		</Modal>
	);
};

export { showUserModal };
