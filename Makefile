# Eigenland: short commands. Write "make" to see the list.
PORT ?= 9090
export PORT
# The version in the app: every commit on main is one number, like the tags of "make push".
# "+" = built with changes that are not committed yet. Without git: dev.
VERSION = $(shell n=$$(git rev-list --count "$$(git merge-base HEAD main)" 2>/dev/null) && echo "v0.$$n$$(git status --porcelain -- web internal cmd | grep -q . && echo +)" || echo dev)
export VERSION
URL := http://localhost:$(PORT)

.DEFAULT_GOAL := help
.PHONY: help start build restart wait collect status logs stop backup restore save-map push ai-local ai-claude folders reset-password

help: ## Show this list
	@awk -F ':.*## ' '/^[a-z-]+:.*## / {printf "  make %-15s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

# Docker would make this folder as root, and then the Claude helper cannot write into it.
folders:
	@mkdir -p -m 700 run

start: folders ## Build and start the app (also after a code change)
	docker compose up --build -d
	@$(MAKE) --no-print-directory wait

build: ## Only build the new version, the app keeps running
	docker compose build app
	@echo "Built. Use it with: make restart"

restart: folders ## Restart the app without a build (after make build or a change in .env)
	docker compose up -d --no-build --force-recreate app
	@$(MAKE) --no-print-directory wait

wait:
	@echo "Waiting for the app ..."
	@curl -fsS --retry 30 --retry-delay 2 --retry-all-errors $(URL)/health 2>/dev/null || \
		{ echo "The app does not answer. Last log lines:"; docker compose logs app --tail 30; exit 1; }
	@echo "Ready: $(URL)"
	@if docker compose port app 9090 | grep -q '^0\.0\.0\.0'; then \
		ip=$$(ip route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p'); \
		if [ -n "$$ip" ]; then echo "On another device in your home network: http://$$ip:$(PORT)"; fi; fi

LOCAL_MODEL ?= qwen3.5:4b
ai-local: ## Install the free AI on this computer (3.3 GB, and 8.5 GB for the program)
	@touch .env; grep -q '^COMPOSE_PROFILES=' .env || echo 'COMPOSE_PROFILES=local-ai' >> .env
	docker compose --profile local-ai up -d ollama
	@docker compose exec -T ollama sh -c 'until ollama list >/dev/null 2>&1; do sleep 1; done'
	docker compose exec -T ollama ollama pull $(LOCAL_MODEL)

# The helper is a service of your user. It starts Claude Code with your login, without files and commands.
ai-claude: folders ## Connect Claude Code on this computer (needs Go and a login in Claude Code)
	@command -v go >/dev/null || { echo "Please install Go first."; exit 1; }
	@claude=$$(command -v claude) || { echo "Please install Claude Code first and log in."; exit 1; }; \
	mkdir -p "$$HOME/.local/bin" "$$HOME/.config/systemd/user" && \
	go build -o "$$HOME/.local/bin/eigenland-claude-helper" ./cmd/claude-helper && \
	printf '%s\n' '[Unit]' 'Description=Eigenland: lets the app ask Claude Code' '[Service]' \
		"ExecStart=\"$$HOME/.local/bin/eigenland-claude-helper\" \"$(CURDIR)/run/claude.sock\" \"$$claude\"" \
		'Restart=on-failure' 'NoNewPrivileges=yes' '[Install]' 'WantedBy=default.target' \
		> "$$HOME/.config/systemd/user/eigenland-claude.service" && \
	systemctl --user daemon-reload && systemctl --user enable eigenland-claude.service && systemctl --user restart eigenland-claude.service
	@sleep 1; systemctl --user is-active eigenland-claude.service
	@echo "Ready. Turn it off: systemctl --user disable --now eigenland-claude.service"

collect: ## Collect the land values of Hamburg now
	@curl -fsS -X POST $(URL)/api/admin/collect/hamburg
	@echo "Started. See the progress with: make status"

status: ## Show the last collector runs and the number of saved values
	@docker compose exec -T db psql -U eigenland -d eigenland \
		-c "SELECT source, status, to_char(started_at AT TIME ZONE 'Europe/Berlin', 'DD Mon HH24:MI') AS started, message FROM job ORDER BY id DESC LIMIT 10" \
		-c "SELECT source, extract(year FROM ref_date)::int AS year, count(*) AS saved_values FROM zone GROUP BY 1, 2 ORDER BY 1, 2" \
		-c "SELECT source, kind, count(*) AS saved FROM (SELECT source, kind FROM place UNION ALL SELECT source, kind FROM flood UNION ALL SELECT source, kind FROM noise) x GROUP BY 1, 2 ORDER BY 1, 2"

logs: ## Follow the app log (stop with Ctrl+C)
	docker compose logs app --tail 30 -f

stop: ## Stop the app (your data stays)
	docker compose stop

# The backup has everything the app collected, the admin changed and the users saved. The
# district borders are not inside: the app creates them itself.
DB := docker compose exec -T db
RUNNING := SELECT count(*) FROM job WHERE status = 'running'

backup: ## Save the data to a zip file in backups/
	@command -v python3 >/dev/null || { echo "Please install python3 first."; exit 1; }
	@running=$$($(DB) psql -U eigenland -d eigenland -tAc "$(RUNNING)") || exit 1; \
	if [ "$$running" != "0" ]; then echo "A collector is running. Wait until it is finished (make status), then try again."; exit 1; fi
	@mkdir -p backups; tmp=$$(mktemp -d); trap 'rm -rf "$$tmp"' EXIT; \
	file=backups/eigenland-$$(date +%Y-%m-%d-%H%M%S).zip; \
	$(DB) pg_dump -U eigenland -d eigenland --data-only -t collection_area -t zone -t job -t setting -t place -t flood -t noise -t transport_line -t timetable -t cell -t book_file -t app_user -t company -t note -t plot -t plot_vote -t search_page > "$$tmp/eigenland.sql" && \
	python3 -m zipfile -c "$$file" "$$tmp/eigenland.sql" && \
	echo "Saved: $$file ($$(du -h "$$file" | cut -f1))"

restore: ## Replace the data with a backup: make restore FILE=backups/....zip
	@test -f "$(FILE)" || { echo "Which file? Example: make restore FILE=backups/eigenland-2026-12-29-180000.zip"; ls backups/*.zip 2>/dev/null; exit 1; }
	@command -v python3 >/dev/null || { echo "Please install python3 first."; exit 1; }
	@tmp=$$(mktemp -d); trap 'rm -rf "$$tmp"' EXIT; \
	python3 -m zipfile -e "$(FILE)" "$$tmp" 2>/dev/null && test -s "$$tmp/eigenland.sql" || { echo "This is not an Eigenland backup."; exit 1; }; \
	printf "This replaces ALL data in the app with $(FILE). Write yes to continue: "; read answer; \
	[ "$$answer" = "yes" ] || { echo "Stopped. Nothing was changed."; exit 1; }; \
	docker compose stop app || exit 1; \
	tables=$$(sed -n 's/^COPY public\.\([a-z_]*\) .*/\1/p' "$$tmp/eigenland.sql" | paste -sd, -); \
	{ echo "TRUNCATE $$tables;"; cat "$$tmp/eigenland.sql"; } | \
		$(DB) psql -U eigenland -d eigenland -q -v ON_ERROR_STOP=1 --single-transaction > /dev/null; result=$$?; \
	docker compose start app; \
	if [ $$result -eq 0 ]; then echo "Restored. Reload the page in your browser."; else echo "Restore failed. Your old data is still there."; exit 1; fi

save-map: ## Save the map data to data/ for git (no users, notes or plots)
	@tmp=$$(mktemp); trap 'rm -f "$$tmp"' EXIT; \
	echo "Saving, this needs some minutes ..."; \
	docker compose exec -T app /eigenland save-map > "$$tmp" || exit 1; \
	rm -f data/map.gz.*; split -b 45m "$$tmp" data/map.gz. && chmod a+rx data && chmod a+r data/map.gz.* && \
	echo "Saved: data/ ($$(du -h "$$tmp" | cut -f1)). Put it on GitHub with:" && \
	echo "  git add data && git commit -m 'New map data' && make push"

push: ## Give every new commit a tag (v0.1, v0.2 ...) and push all to GitHub
	@git log --reverse --format=%H main | { n=0; while read commit; do n=$$((n+1)); \
		git rev-parse -q --verify "refs/tags/v0.$$n" >/dev/null || git tag -a "v0.$$n" "$$commit" -m "$$(git log -1 --format=%s $$commit)" || exit 1; done; }
	git push -u origin main --tags

reset-password: ## Forgot a password? make reset-password NAME=Mohammad
	@test -n "$(NAME)" || { echo "Which user? Example: make reset-password NAME=Mohammad"; exit 1; }
	@echo "UPDATE app_user SET hash = NULL WHERE lower(name) = lower(:'name') RETURNING name AS reset" | \
		$(DB) psql -U eigenland -d eigenland -v name="$(NAME)"
	@echo "If the name is in the list above: choose it in the app and enter a new password (4 to 6 characters)."
