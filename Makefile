.PHONY: run build

run: node_modules/.package-lock.json
	npm run dev -- --open

build: node_modules/.package-lock.json
	npm run build

node_modules/.package-lock.json: package.json package-lock.json
	npm install
	touch $@
