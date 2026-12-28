import { lazy, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

const meeting = /^\/meet(\/|$)/.test(location.pathname);
const demo = /^\/meet\/lab\/?$/.test(location.pathname);
if (meeting) {
	const page = demo ? "討論試驗室" : /^\/meet\/setup(\/|$)/.test(location.pathname) ? "會議設定" : "視訊會議";
	document.title = `Omni Meet · ${page}`;
	const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
	if (icon) icon.href = "/omni-meet.svg";
}

// Keep the three dynamic imports separate so Vite preloads each route's own CSS.
export const App = demo ? lazy(() => import("./meeting/lab/Demo")) : meeting ? lazy(() => import("./meeting/Meeting")) : lazy(() => import("./App.tsx"));

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<App />
	</StrictMode>
);
