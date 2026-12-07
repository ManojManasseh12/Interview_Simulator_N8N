# Adaptive Interview Simulator

> "An interview that actually reacts to what you just said."

Most interview tools generate a fixed list of questions up front. This one runs a
**live adaptive interview**: the AI asks a question, evaluates the candidate's
real answer, then decides the next question based on that answer — probing weak
areas, advancing past strong ones, and escalating difficulty as appropriate.

## Stack

- **n8n (Cloud)** — form-triggered setup + per-turn orchestration
- **Claude API** — evaluation, decision-making, question generation, report
- **Streamlit** — chat UI + PDF report download
- **python-dotenv** — secret management

## Status

🚧 Under construction. The commit history tells the story from LLM inference to
the finished product. Documentation lands in the final commit.

## Quickstart (once complete)

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # add ANTHROPIC_API_KEY (+ n8n URL if using n8n)
streamlit run app.py
```

## License

MIT — see [LICENSE](LICENSE).
