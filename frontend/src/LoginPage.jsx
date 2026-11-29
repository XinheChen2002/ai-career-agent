import { useState } from "react";
import { login, register } from "./careerApi";

// Login / register page. Uses the same inline-style look as the dashboard.
const inputStyle = {
  width: "100%",
  padding: "9px 12px",
  border: "1px solid #e8e6df",
  borderRadius: 8,
  fontSize: 13,
  background: "#fafaf7",
  color: "#1a1a18",
  outline: "none",
  boxSizing: "border-box",
};
const labelStyle = { fontSize: 11, color: "#8a8880", marginBottom: 4 };

export default function LoginPage({ onSignedIn }) {
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const user =
        mode === "login"
          ? await login(form.email, form.password)
          : await register(form.name, form.email, form.password);
      onSignedIn(user);
    } catch (err) {
      setError(err.message || "Could not sign in.");
      setBusy(false);
    }
  }

  return (
    <div style={{ fontFamily: "sans-serif", background: "#f7f6f1", minHeight: "100vh" }}>
      <div style={{ background: "#1a1a18", padding: "20px 28px" }}>
        <div style={{ fontSize: 18, fontWeight: 700, color: "#fff", fontFamily: "'Syne', sans-serif" }}>AI Career Agent</div>
        <div style={{ fontSize: 11, color: "#8a8880", marginTop: 2 }}>{mode === "login" ? "Log in" : "Create an account"}</div>
      </div>
      <form
        onSubmit={submit}
        style={{ maxWidth: 360, margin: "40px auto", background: "#fff", border: "1px solid #e8e6df", borderRadius: 12, padding: 24 }}
      >
        {mode === "register" && (
          <div style={{ marginBottom: 12 }}>
            <div style={labelStyle}>NAME</div>
            <input style={inputStyle} value={form.name} onChange={(e) => set("name", e.target.value)} required maxLength={100} />
          </div>
        )}
        <div style={{ marginBottom: 12 }}>
          <div style={labelStyle}>EMAIL</div>
          <input style={inputStyle} type="email" value={form.email} onChange={(e) => set("email", e.target.value)} required />
        </div>
        <div style={{ marginBottom: 16 }}>
          <div style={labelStyle}>PASSWORD</div>
          <input
            style={inputStyle}
            type="password"
            value={form.password}
            onChange={(e) => set("password", e.target.value)}
            required
            minLength={mode === "register" ? 8 : 1}
            maxLength={72}
          />
        </div>
        {error && <div role="alert" style={{ fontSize: 12, color: "#b3402a", marginBottom: 12 }}>{error}</div>}
        <button
          type="submit"
          disabled={busy}
          style={{
            background: busy ? "#9b9990" : "#1a1a18",
            color: "#fff",
            border: "none",
            borderRadius: 8,
            padding: "10px 24px",
            fontSize: 13,
            fontWeight: 600,
            cursor: busy ? "not-allowed" : "pointer",
            fontFamily: "'Syne', sans-serif",
          }}
        >
          {busy ? "Please wait..." : mode === "login" ? "Log in" : "Register"}
        </button>
        <div style={{ fontSize: 12, color: "#8a8880", marginTop: 14 }}>
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setError("");
              setMode(mode === "login" ? "register" : "login");
            }}
            style={{ color: "#1a1a18" }}
          >
            {mode === "login" ? "Need an account? Register" : "Have an account? Log in"}
          </a>
        </div>
      </form>
    </div>
  );
}
