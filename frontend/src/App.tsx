import { useRoute } from "./hooks/useRoute";
import { DashboardPage } from "./pages/DashboardPage";
import { KioskPage } from "./pages/KioskPage";

export function App() {
  const { pathname, navigate } = useRoute();

  if (pathname === "/kiosk" || pathname.startsWith("/kiosk/")) {
    return <KioskPage onNavigate={navigate} />;
  }

  return <DashboardPage onNavigate={navigate} />;
}
