import { Portal } from "@solidjs/web";
import { createEffect, createSignal, createUniqueId, Show } from "solid-js";

import { Button } from "./Button";

interface BaseDialogProps {
	isOpen: boolean;
	onClose: () => void;
	title: string;
	confirmText?: string;
	cancelText?: string;
	confirmVariant?: "default" | "play" | "stop" | "accent";
}

interface InputDialogProps extends BaseDialogProps {
	variant: "input";
	onConfirm: (value: string) => void;
	label: string;
	initialValue?: string;
}

interface ConfirmationDialogProps extends BaseDialogProps {
	variant: "confirmation";
	onConfirm: () => void;
	message: string;
}

type DialogProps = InputDialogProps | ConfirmationDialogProps;

export const Dialog = (props: DialogProps) => {
	const [inputValue, setInputValue] = createSignal("");
	const dialogId = createUniqueId();

	createEffect(
		() =>
			props.isOpen && props.variant === "input"
				? (props.initialValue ?? "")
				: undefined,
		(maybeInitialValue) => {
			if (maybeInitialValue !== undefined) {
				setInputValue(maybeInitialValue);
			}
		},
	);

	function handleConfirm() {
		if (props.variant === "input") {
			const value = inputValue().trim();
			if (value) {
				props.onConfirm(value);
				props.onClose();
			}
		} else {
			props.onConfirm();
			props.onClose();
		}
	}

	return (
		<Show when={props.isOpen}>
			<Portal>
				<dialog
					ref={(dialog) => {
						queueMicrotask(() => {
							if (dialog.isConnected) {
								dialog.showModal();
								dialog.querySelector("input")?.select();
							}
						});
					}}
					aria-labelledby={dialogId}
					class="glass-popover m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl p-6 text-white backdrop:bg-black/50 backdrop:backdrop-blur-sm"
					onCancel={props.onClose}
					onPointerDown={(event) => {
						if (event.target !== event.currentTarget) {
							return;
						}

						const { left, right, top, bottom } =
							event.currentTarget.getBoundingClientRect();

						if (
							event.clientX < left ||
							event.clientX > right ||
							event.clientY < top ||
							event.clientY > bottom
						) {
							props.onClose();
						}
					}}
				>
					<h3 id={dialogId} class="text-lg font-semibold text-white mb-4">
						{props.title}
					</h3>
					{props.variant === "input" ? (
						<label class="block mb-3">
							<span class="text-sm text-gray-300 mb-2 block">
								{props.label}
							</span>
							<input
								type="text"
								value={inputValue()}
								onInput={(e) => setInputValue(e.currentTarget.value)}
								onKeyDown={(e) => {
									if (e.key === "Enter" && !e.shiftKey) {
										e.preventDefault();
										handleConfirm();
									}
								}}
								class="glass-input w-full px-3 py-2 rounded-lg text-white placeholder-gray-500 focus:outline-none"
								placeholder="Enter name"
							/>
						</label>
					) : (
						<p class="text-sm text-gray-300 mb-6 leading-relaxed">
							{props.message}
						</p>
					)}
					<div class="flex justify-end gap-3">
						<Button onClick={() => props.onClose()}>
							{props.cancelText ?? "Cancel"}
						</Button>
						<Button
							onClick={handleConfirm}
							variant={props.confirmVariant ?? "accent"}
						>
							{props.confirmText ??
								(props.variant === "input" ? "Save" : "Confirm")}
						</Button>
					</div>
				</dialog>
			</Portal>
		</Show>
	);
};
