import { defineConfig } from "oxfmt";

export default defineConfig({
	useTabs: true,
	printWidth: 80,
	sortImports: true,
	sortPackageJson: false,
	ignorePatterns: ["dist/", "README.md"],
});
