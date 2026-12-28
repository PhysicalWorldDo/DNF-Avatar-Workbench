// Display preferences are independent of project files and wardrobe cards.
function readPreference(key: string): string | null {
  try {
    return localStorage.getItem(`dnf-avatar-workbench.${key}`);
  } catch {
    return null;
  }
}

function savePreference(key: string, value: string): void {
  try {
    localStorage.setItem(`dnf-avatar-workbench.${key}`, value);
  } catch {
    // A read-only WebView profile can still switch modes for this session.
  }
}

export function bindTheme(button: HTMLButtonElement): void {
  const label = button.querySelector("span")!;
  function apply(light: boolean): void {
    document.documentElement.dataset.theme = light ? "light" : "dark";
    label.textContent = light ? "深色" : "浅色";
    button.title = `切换到${label.textContent}模式`;
    button.setAttribute("aria-label", button.title);
  }
  apply(readPreference("theme") === "light");
  button.addEventListener("click", () => {
    const light = document.documentElement.dataset.theme !== "light";
    apply(light);
    savePreference("theme", light ? "light" : "dark");
  });
}

export function bindBackdrop(
  controls: HTMLElement,
  canvas: HTMLElement,
  showError: (message: string) => void,
): void {
  const presets = Array.from(controls.querySelectorAll<HTMLInputElement>('input[name="backdrop"]'));
  const color = controls.querySelector<HTMLInputElement>("#backdrop-color")!;
  const file = controls.querySelector<HTMLInputElement>("#backdrop-file")!;
  const choose = controls.querySelector<HTMLButtonElement>("#choose-backdrop")!;
  let activeUrl = "";
  let selection = 0;

  function apply(value: string, url = ""): void {
    selection++;
    for (const preset of presets) preset.checked = preset.value === value;
    color.classList.toggle("selected", value === "color");
    choose.classList.toggle("selected", value === "image");
    canvas.classList.toggle("checkerboard", value === "checker");
    canvas.dataset.backdrop = value;
    canvas.style.backgroundColor = value === "color" ? color.value : "";
    canvas.style.backgroundImage = url ? `url("${url}")` : "";
    if (activeUrl) URL.revokeObjectURL(activeUrl);
    activeUrl = url;
    // Only retain a preset or a color. A local file stays in this window.
    if (!url) savePreference("backdrop", value === "color" ? color.value : value);
  }

  const saved = readPreference("backdrop");
  if (saved && /^#[0-9a-f]{6}$/i.test(saved)) {
    color.value = saved;
    apply("color");
  } else {
    apply(presets.find((preset) => preset.value === saved)?.value ?? "checker");
  }
  for (const preset of presets) {
    preset.addEventListener("change", () => apply(preset.value));
  }
  color.addEventListener("click", () => apply("color"));
  color.addEventListener("input", () => apply("color"));
  choose.addEventListener("click", () => file.click());
  file.addEventListener("change", async () => {
    const image = file.files?.[0];
    file.value = "";
    if (!image) return;
    const request = ++selection;
    if (!["image/png", "image/jpeg", "image/webp"].includes(image.type)) {
      showError("底图支持 PNG、JPG 和 WebP 图片。");
      return;
    }
    const url = URL.createObjectURL(image);
    const probe = new Image();
    probe.src = url;
    try {
      await probe.decode();
    } catch {
      URL.revokeObjectURL(url);
      if (request === selection) showError("无法读取这张底图，请选择另一张图片。");
      return;
    }
    if (request === selection) apply("image", url);
    else URL.revokeObjectURL(url);
  });
}
