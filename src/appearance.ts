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
