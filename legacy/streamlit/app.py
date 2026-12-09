"""Legacy Streamlit entry point (deprecated).

The primary UI is now the Next.js app in ``frontend/``. This launcher is kept
temporarily so the old Streamlit UI can be compared during the migration.

Run from the repository root:

    streamlit run legacy/streamlit/app.py

The Streamlit code itself lives in ``backend/app/ui/`` because it shares the
Python service layer with the FastAPI backend.
"""

from __future__ import annotations

import sys
from pathlib import Path

# Put the Python backend on the import path so ``app.*`` imports resolve.
BACKEND_ROOT = Path(__file__).resolve().parents[2] / "backend"
sys.path.insert(0, str(BACKEND_ROOT))

from app.ui.streamlit_app import main  # noqa: E402

if __name__ == "__main__":
    main()
