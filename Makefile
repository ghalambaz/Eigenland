# Eigenland: short commands. Write "make" to see the list.
PORT ?= 9090
export PORT
URL := http://localhost:$(PORT)

.DEFAULT_GOAL := help
.PHONY: help start collect status logs stop

help: ## Show this list
	@awk -F ':.*## ' '/^[a-z]+:.*## / {printf "  make %-9s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

start: ## Build and start the app (also after a code change)
	docker compose up --build -d
	@echo "Waiting for the app ..."
	@curl -fsS --retry 30 --retry-delay 2 --retry-all-errors $(URL)/health 2>/dev/null || \
		{ echo "The app does not answer. Last log lines:"; docker compose logs app --tail 30; exit 1; }
	@echo "Ready: $(URL)"

collect: ## Collect the land values of Hamburg now
	@curl -fsS -X POST $(URL)/api/admin/collect/hamburg
	@echo "Started. See the progress with: make status"

status: ## Show the last collector runs and the number of saved values
	@docker compose exec -T db psql -U eigenland -d eigenland \
		-c "SELECT source, status, to_char(started_at AT TIME ZONE 'Europe/Berlin', 'DD Mon HH24:MI') AS started, message FROM job ORDER BY id DESC LIMIT 5" \
		-c "SELECT source, extract(year FROM ref_date)::int AS year, count(*) AS saved_values FROM zone GROUP BY 1, 2 ORDER BY 1, 2"

logs: ## Follow the app log (stop with Ctrl+C)
	docker compose logs app --tail 30 -f

stop: ## Stop the app (your data stays)
	docker compose stop
