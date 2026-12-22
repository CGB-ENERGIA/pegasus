import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles.css";
import App from "./App";
import { AuthGate } from "./auth/AuthGate";
// Por último: o conjunto de controles vale sobre os estilos de cada tela.
import "./components/controls.css";

/** O mapa é a parte pesada: baixa enquanto a pessoa ainda está no login. */
const warmUp = () => void import("./components/OperationsMap").catch(() => undefined);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthGate warmUp={warmUp}>
      <App />
    </AuthGate>
  </StrictMode>
);
