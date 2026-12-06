import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Tries these in order; "py" is the Windows launcher and skips the Microsoft Store stub.
const PYTHON_CANDIDATES = process.env.PYTHON
  ? [process.env.PYTHON]
  : process.platform === "win32" ? ["py", "python", "python3"] : ["python3", "python"];
const upload = multer({
  dest: path.join(__dirname, "uploads"),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    cb(null, /\.(jpe?g|png|pdf)$/i.test(file.originalname)),
});

const app = express();
app.use(cors({ origin: process.env.CLIENT_URL }));

function runWith(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args);
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", () => {
      try { resolve(JSON.parse(out)); }
      catch { reject(new Error(err || out || "OCR failed to run")); }
    });
  });
}

async function runOcr(file, obtained, total, name) {
  const args = [path.join(__dirname, "ocr", "verify.py"), file, obtained, total || "", name || ""];
  let lastErr;
  for (const cmd of PYTHON_CANDIDATES) {
    try {
      return await runWith(cmd, cmd === "py" ? ["-3", ...args] : args);
    } catch (e) { lastErr = e; }
  }
  throw new Error("Could not run Python. Install Python from python.org (tick 'Add to PATH'), then restart the server. Details: " + lastErr?.message);
}

app.post("/api/verify", upload.single("resultCard"), async (req, res) => {
  const { name, email, cnic, obtained, total } = req.body;
  const file = req.file;
  const cleanup = () => file && fs.unlink(file.path, () => {});
  try {
    const errors = [];
    if (!name?.trim()) errors.push("Name is required.");
    if (!/^[^\s@]+@gmail\.com$/i.test(email || "")) errors.push("Enter a valid Gmail address.");
    if (!/^\d{5}-?\d{7}-?\d$/.test(cnic || "")) errors.push("CNIC must be 13 digits (e.g. 35202-1234567-1).");
    if (!/^\d+(\.\d+)?$/.test(obtained || "")) errors.push("Obtained marks must be a number.");
    if (total && !/^\d+(\.\d+)?$/.test(total)) errors.push("Total marks must be a number.");
    if (!file) errors.push("Upload the result card as JPG, PNG or PDF.");
    if (errors.length) { cleanup(); return res.status(400).json({ status: "invalid", errors }); }

    const ocr = await runOcr(file.path, obtained, total, name);
    cleanup();
    if (ocr.error) return res.status(500).json({ status: "failed", errors: [ocr.error] });

    if (ocr.text_length < 20)
      return res.json({ status: "mismatch", reasons: ["The card could not be read. Upload a clearer, straight, well-lit scan."], ocr });

    const reasons = [];
    if (!ocr.marks_match) {
      if (ocr.evidence === "words_disagree")
        reasons.push(`Marks mismatch: you typed ${ocr.typed_obtained}, but the result card states ${ocr.marks_in_words} obtained marks.`);
      else
        reasons.push(`Marks mismatch: you typed ${ocr.typed_obtained}, but that number could not be found on the result card. If the number is correct, upload a clearer, straighter photo.`);
    }
    const notes = [];
    if (total && ocr.total_status === "impossible")
      reasons.push(`Total marks mismatch: total marks (${ocr.typed_total}) cannot be smaller than obtained marks (${ocr.typed_obtained}).`);
    if (total && ocr.total_status === "unconfirmed")
      notes.push(`Total marks (${ocr.typed_total}) could not be read clearly from the card photo, so it was not checked. Obtained marks were checked.`);
    if (!ocr.name_found)
      reasons.push("Document mismatch: the name you typed was not found on the result card.");

    res.json(reasons.length ? { status: "mismatch", reasons, ocr } : { status: "verified", notes, ocr });
  } catch (e) {
    cleanup();
    res.status(500).json({ status: "failed", errors: [e.message] });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`API running on port ${PORT}`));
