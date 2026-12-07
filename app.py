"""Streamlit entry point.

Run with:
    streamlit run app.py
"""

from __future__ import annotations

import sys
from pathlib import Path

# Make the repo root importable when Streamlit runs this file from anywhere.
sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.ui.streamlit_app import main  # noqa: E402

if __name__ == "__main__":
    main()
