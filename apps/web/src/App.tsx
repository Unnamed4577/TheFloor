import { useEffect } from "react";
import { fetchProfile } from "./lib/api";
import { useAppStore } from "./store/useAppStore";
import { Toasts } from "./components/Toasts";
import { HomePage } from "./pages/HomePage";
import { RoomPage } from "./pages/RoomPage";
import { PackEditorPage } from "./pages/PackEditorPage";

function parseHash() {
  const hash = window.location.hash;
  if (hash === "#/editor") return { page: "editor" as const };
  if (hash.startsWith("#/room/")) {
    const roomId = decodeURIComponent(hash.slice(7));
    if (roomId) return { page: "room" as const, roomId };
  }
  return { page: "home" as const };
}

export function App() {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const setProfile = useAppStore((s) => s.setProfile);

  useEffect(() => {
    const initial = parseHash();
    setView(initial);
    fetchProfile()
      .then(setProfile)
      .catch(() => {});

    const onHash = () => setView(parseHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [setView, setProfile]);

  return (
    <>
      <Toasts />
      {view.page === "home" && <HomePage />}
      {view.page === "editor" && <PackEditorPage />}
      {view.page === "room" && <RoomPage roomId={view.roomId} />}
    </>
  );
}
