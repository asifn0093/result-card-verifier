import { useState } from "react";
const API = import.meta.env.VITE_API_URL || "";

const empty = { name: "", email: "", cnic: "", obtained: "", total: "" };

export default function App() {
  const [form, setForm] = useState(empty);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    const data = new FormData();
    Object.entries(form).forEach(([k, v]) => data.append(k, v));
    if (file) data.append("resultCard", file);
    try {
      const res = await fetch(`${API}/api/verify`, { method: "POST", body: data});
      setResult(await res.json());
    } catch {
      setResult({ status: "failed", errors: ["Cannot reach the server. Is it running on port 5000?"] });
    }
    setBusy(false);
  }

  return (
    <main>
      <header>
        <h1>Check your intermediate result</h1>
        <p>Enter your details and upload your result card. We compare your marks with the card.</p>
      </header>

      <form onSubmit={submit}>
        <label>Full name
          <input value={form.name} onChange={set("name")} placeholder="As printed on the result card" required />
        </label>
        <label>Gmail
          <input type="email" value={form.email} onChange={set("email")} placeholder="name@gmail.com" required />
        </label>
        <label>CNIC
          <input value={form.cnic} onChange={set("cnic")} placeholder="35202-1234567-1" inputMode="numeric" required />
        </label>
        <div className="row">
          <label>Obtained marks
            <input value={form.obtained} onChange={set("obtained")} inputMode="decimal" required />
          </label>
          <label>Total marks <span className="hint">(optional)</span>
            <input value={form.total} onChange={set("total")} inputMode="decimal" />
          </label>
        </div>
        <label>Result card
          <input type="file" accept=".jpg,.jpeg,.png,.pdf" onChange={(e) => setFile(e.target.files[0])} required />
        </label>
        <button disabled={busy}>{busy ? "Reading result card…" : "Verify result card"}</button>
      </form>

      {result?.status === "verified" && (
        <section className="box ok" role="status">
          <h2>Result card verified</h2>
          <p>The marks you typed match your result card.</p>
          {result.notes?.map((n, i) => <p key={i} className="note">{n}</p>)}
        </section>
      )}
      {result?.status === "mismatch" && (
        <section className="box bad" role="alert">
          <h2>Result card not verified</h2>
          <ul>{result.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </section>
      )}
      {(result?.status === "invalid" || result?.status === "failed") && (
        <section className="box bad" role="alert">
          <h2>{result.status === "invalid" ? "Fix these fields" : "Something went wrong"}</h2>
          <ul>{result.errors.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </section>
      )}
    </main>
  );
}
