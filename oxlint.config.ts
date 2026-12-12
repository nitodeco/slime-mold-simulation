import { defineConfig } from "oxlint";

export default defineConfig({
	plugins: ["typescript", "unicorn", "oxc", "import", "jsx-a11y"],
	options: { typeAware: true },
	categories: { correctness: "error", perf: "error" },
	rules: {
		"no-debugger": "error",
		"prefer-const": "error",
		"import/no-cycle": "error",
		"import/no-duplicates": "error",
		"typescript/consistent-type-imports": "error",
		"typescript/no-explicit-any": "warn",
		"typescript/no-misused-promises": [
			"error",
			{ checksVoidReturn: { attributes: false } },
		],
	},
});
