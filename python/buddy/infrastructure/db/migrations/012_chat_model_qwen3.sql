-- Qwen3 4B Instruct replaces the Llama 3.2 models (which are uninstalled): a model picked earlier in Settings
-- would otherwise point chat at a model that is no longer there.
UPDATE config SET value = 'qwen3:4b-instruct' WHERE key = 'chat_model' AND value IN ('llama3.2:3b', 'llama3.2:1b', 'llama3.2:3b:latest', 'llama3.2:1b:latest', 'llama3.2', 'llama3.2:latest');
UPDATE config SET value = '' WHERE key = 'grammar_model' AND value LIKE 'llama3.2%';
