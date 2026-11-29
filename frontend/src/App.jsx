import { useEffect, useState } from "react";
import CareerAgentDashboard from "./CareerAgentDashboard_aligned";
import LoginPage from "./LoginPage";
import { fetchMe, hasToken, logout, setSessionExpiredHandler } from "./careerApi";

function App() {
  const [user, setUser] = useState(null);
  // False while a saved token is being checked.
  const [checking, setChecking] = useState(hasToken());

  useEffect(() => {
    setSessionExpiredHandler(() => setUser(null));
    if (!hasToken()) return;
    fetchMe().then((me) => {
      setUser(me);
      setChecking(false);
    });
  }, []);

  if (checking) return null;
  if (!user) return <LoginPage onSignedIn={setUser} />;

  return (
    <>
      <div style={{ background: "#1a1a18", color: "#8a8880", fontSize: 11, padding: "6px 28px", textAlign: "right" }}>
        {user.name} ·{" "}
        <a
          href="#"
          style={{ color: "#fff" }}
          onClick={(e) => {
            e.preventDefault();
            logout();
            setUser(null);
          }}
        >
          Log out
        </a>
      </div>
      <CareerAgentDashboard />
    </>
  );
}

export default App;
