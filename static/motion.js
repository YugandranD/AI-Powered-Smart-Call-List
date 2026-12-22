// CSS supplies keyboard feedback. Start the touch highlight at the pointer.
document.addEventListener("pointerdown", (event) => {
  const button = event.target.closest("button.btn");
  if (
    !button ||
    button.disabled ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const rect = button.getBoundingClientRect();
  const ripple = document.createElement("span");
  ripple.className = "ripple";
  ripple.style.left = event.clientX - rect.left + "px";
  ripple.style.top = event.clientY - rect.top + "px";
  ripple.addEventListener("animationend", () => ripple.remove(), {
    once: true,
  });
  button.append(ripple);
});
const reveal = document.querySelector("#reveal");
if (reveal)
  reveal.onclick = () => {
    const pin = document.querySelector("#pin");
    const show = pin.type === "password";
    pin.type = show ? "text" : "password";
    reveal.setAttribute("aria-pressed", String(show));
    reveal.setAttribute("aria-label", show ? "Hide PIN" : "Show PIN");
  };
