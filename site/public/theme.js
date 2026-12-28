// Runs before the page is drawn, so a saved shift never flashes.
let shift = null;
try {
  shift = localStorage.getItem("shift");
} catch {
  // Storage can be switched off. The computer's own setting is used then.
}
if (shift !== "day" && shift !== "night") shift = matchMedia("(prefers-color-scheme: dark)").matches ? "night" : "day";
document.documentElement.dataset.shift = shift;
document.documentElement.classList.add("js");
