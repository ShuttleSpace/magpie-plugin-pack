import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { createNestStore } from "./store.js";
import "./styles.css";

const store = createNestStore();
store.init();

createRoot(document.getElementById("root")).render(<App store={store} />);
