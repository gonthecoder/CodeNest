# Qwen Learning Advisor evaluation

Run `pnpm rag:phase5:test` for the evaluation cases and `pnpm rag:phase5` with a local Ollama instance and the reviewed, indexed course catalogue for a live evaluation. Record the model, environment, retrieval and composition results, and latency. Keep learner data and secrets out of the report.

When evaluating post-quiz suggestions, first verify that the score and rule-based list appear before any AI request. After accepting a roadmap, request suggestions and check that each selected course belongs to that plan, remains published and has an unchanged reviewed source. Completed courses must not be selected. Check that the request leaves the accepted roadmap untouched.

Repeat without an accepted plan and with Ollama unavailable. The rule-based list must remain available. Treat mocked invalid-output and outage tests as fallback coverage, separate from the live model result.
