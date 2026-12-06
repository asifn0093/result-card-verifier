# Result card verifier (prototype)

React (Vite) + Express + Python OCR (Tesseract).

## One-time setup
1. Install Node.js 18+ and Python 3.9+.
2. Install the Tesseract OCR program:
   - Windows: https://github.com/UB-Mannheim/tesseract/wiki (tick "Add to PATH")
   - Mac: `brew install tesseract`   Ubuntu: `sudo apt install tesseract-ocr`
3. For PDF cards also install Poppler (Windows: add its `bin` folder to PATH; Mac: `brew install poppler`; Ubuntu: `sudo apt install poppler-utils`).
4. Python packages: `cd server/ocr && pip install -r requirements.txt`

## Run (two terminals)
```
cd server && npm install && npm start
cd client && npm install && npm run dev
```
Open http://localhost:5173

## How it decides
OCR reads the card, then checks that the typed obtained marks appear as a number on the card.
Mismatch messages list the marks found near "Obtained / Total / Marks" labels.
Prototype limit: it checks that the number exists on the card, not which exact cell it sits in.
