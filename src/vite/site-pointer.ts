/** Small glass pointer based on mikematas.com; this module only controls DOM. */
let shared: { readonly dispose: () => void; users: number } | undefined;

const browsingSize = 24;
const actionSize = 18;

/** Share one DOM controller across roots and release it after the last owner. */
export function installSitePointer() {
	const controller = (shared ??= { dispose: createSitePointer(), users: 0 });
	controller.users++;
	let active = true;
	return () => {
		if (!active) return;
		active = false;
		if (--controller.users === 0) {
			controller.dispose();
			shared = undefined;
		}
	};
}

function createSitePointer() {
	const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
	const pointer = document.createElement("div");
	pointer.setAttribute("data-site-pointer", "");
	pointer.setAttribute("aria-hidden", "true");
	pointer.hidden = true;
	Object.assign(pointer.style, {
		position: "fixed",
		top: "0",
		left: "0",
		width: `${browsingSize}px`,
		height: `${browsingSize}px`,
		borderRadius: "50%",
		pointerEvents: "none",
		zIndex: "2147483647",
		backdropFilter: "invert(30%) blur(3px)",
		WebkitBackdropFilter: "invert(30%) blur(3px)",
		translate: "-100px -100px",
		scale: "1",
		contain: "layout style size",
	});
	document.body.appendChild(pointer);
	const cursorStyle = document.createElement("style");
	cursorStyle.textContent =
		"html:is([data-site-pointer-active],[data-site-pointer-grab]),html:is([data-site-pointer-active],[data-site-pointer-grab]) *,html:is([data-site-pointer-active],[data-site-pointer-grab]) *::before,html:is([data-site-pointer-active],[data-site-pointer-grab]) *::after{cursor:none!important}";
	const sizeStyle = document.createElement("style");
	sizeStyle.textContent =
		"[data-site-pointer]{transition:scale 240ms cubic-bezier(0.22,1,0.36,1)}" +
		"@media(prefers-reduced-motion:reduce){[data-site-pointer]{transition:none}}";
	document.head.appendChild(cursorStyle);
	document.head.appendChild(sizeStyle);
	let grab = false;
	let action = false;
	let grabbing = false;
	let frame = 0;
	let x = 0;
	let y = 0;
	let scale = 1;
	let previousTarget: EventTarget | null = null;
	let displayedScale = 1;
	const conceal = () => {
		cancelAnimationFrame(frame);
		frame = 0;
		if (!pointer.hidden) {
			pointer.hidden = true;
			pointer.style.willChange = "auto";
			document.documentElement.removeAttribute("data-site-pointer-active");
		}
	};
	const hide = () => {
		grabbing = false;
		grab = false;
		document.documentElement.removeAttribute("data-site-pointer-grab");
		conceal();
		previousTarget = null;
	};
	const classify = (element: EventTarget | null) => {
		previousTarget = element;
		grab = false;
		action = false;
		if (element instanceof Element) {
			grab = element.closest("[data-pointer-grab], [draggable=true]") !== null;
			action =
				element.closest(
					"a[href], button, input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=button], [role=link], summary, label, [data-clickable]",
				) !== null;
		}
		// The target changes the circle size only. It never enables a native cursor.
		scale = grab || action ? actionSize / browsingSize : 1;
	};
	const move = (event: PointerEvent) => {
		if (!fine.matches || event.pointerType !== "mouse" || document.hidden) {
			hide();
			return;
		}
		if (!grabbing && event.target !== previousTarget) classify(event.target);
		x = event.clientX;
		y = event.clientY;
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			// Position follows each frame. Only the size has a transition.
			pointer.style.translate = `${x - browsingSize / 2}px ${y - browsingSize / 2}px`;
			if (scale !== displayedScale) {
				pointer.style.scale = String(scale);
				displayedScale = scale;
			}
			if (pointer.hidden) {
				pointer.style.willChange = "translate, scale";
				document.documentElement.setAttribute("data-site-pointer-active", "");
				pointer.hidden = false;
			}
		});
	};
	const press = (event: PointerEvent) => {
		if (!fine.matches || event.pointerType !== "mouse") {
			hide();
			return;
		}
		if (event.target !== previousTarget) classify(event.target);
		grabbing = true;
		scale = grab || action ? actionSize / browsingSize : 1;
		document.documentElement.setAttribute("data-site-pointer-grab", "");
		move(event);
	};
	const release = (event: PointerEvent) => {
		if (!grabbing) return;
		grabbing = false;
		document.documentElement.removeAttribute("data-site-pointer-grab");
		if (event.target !== previousTarget) classify(event.target);
		move(event);
	};
	const cancel = () => {
		grabbing = false;
		document.documentElement.removeAttribute("data-site-pointer-grab");
		previousTarget = null;
	};
	const visibility = () => {
		if (document.hidden) hide();
	};
	document.addEventListener("pointermove", move, { passive: true });
	document.addEventListener("pointerdown", press, {
		capture: true,
		passive: true,
	});
	document.addEventListener("pointerup", release, {
		capture: true,
		passive: true,
	});
	document.addEventListener("pointercancel", cancel);
	document.addEventListener("pointerleave", hide);
	document.addEventListener("visibilitychange", visibility);
	window.addEventListener("blur", hide);
	fine.addEventListener("change", hide);
	return () => {
		hide();
		pointer.remove();
		cursorStyle.remove();
		sizeStyle.remove();
		document.removeEventListener("pointermove", move);
		document.removeEventListener("pointerdown", press, true);
		document.removeEventListener("pointerup", release, true);
		document.removeEventListener("pointercancel", cancel);
		document.removeEventListener("pointerleave", hide);
		document.removeEventListener("visibilitychange", visibility);
		window.removeEventListener("blur", hide);
		fine.removeEventListener("change", hide);
	};
}
