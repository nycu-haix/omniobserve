import { lazy, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
export const App = lazy(() =>
	/^\/meet\/lab\/?$/.test(location.pathname) ? import("./meeting/lab/Demo") : /^\/meet(\/|$)/.test(location.pathname) ? import("./meeting/Meeting") : import("./App.tsx")
);

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<App />
	</StrictMode>
);
