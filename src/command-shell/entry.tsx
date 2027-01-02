// Set before importing either reusable view (legacy isolated fixtures remain usable).
window.__BLOOM_COMMAND_SHELL__ = true;
const { createRoot } = await import("react-dom/client");
const { CommandShell } = await import("./shell");
const { startGlass } = await import("../glass");
startGlass();
createRoot(document.getElementById("root")!).render(<CommandShell />);
export {};
