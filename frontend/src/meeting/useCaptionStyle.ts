import { useState, type CSSProperties } from "react";

const storageKey = "om-meet-caption-style";
export const captionFields = [
	{
		key: "fontFamily",
		label: "字型",
		options: [
			["無襯線", 'Roboto, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif'],
			["襯線", 'Georgia, "Songti TC", "Noto Serif TC", PMingLiU, serif'],
			["等寬", "ui-monospace, Menlo, Consolas, monospace"]
		]
	},
	{
		key: "fontSize",
		label: "字型大小",
		options: [
			["小", "18px"],
			["中", "24px"],
			["大", "30px"],
			["特大", "36px"]
		]
	},
	{
		key: "color",
		label: "字型顏色",
		options: [
			["白色", "#ffffff"],
			["淺黃色", "#ffe28c"],
			["淺藍色", "#a8c7fa"],
			["淺綠色", "#c4eed0"],
			["粉紅色", "#ffb4ab"]
		]
	},
	{
		key: "backgroundColor",
		label: "背景顏色",
		options: [
			["透明", "transparent"],
			["黑色", "#000000"],
			["深灰色", "#333537"],
			["深藍色", "#062e6f"]
		]
	}
] as const;

type Choices = Record<(typeof captionFields)[number]["key"], string>;
const defaults: Choices = { fontFamily: captionFields[0].options[0][1], fontSize: "24px", color: "#ffffff", backgroundColor: "transparent" };

function readChoices() {
	const choices = { ...defaults };
	try {
		const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
		for (const { key, options } of captionFields) {
			if (options.some(([, value]) => value === saved?.[key])) choices[key] = saved[key];
		}
	} catch {
		// Browsers can block storage access or have stale data.
		return defaults;
	}
	return choices;
}

export function useCaptionStyle() {
	const [choices, setChoices] = useState(readChoices);
	const [unsaved, setUnsaved] = useState(false);
	function apply(next: Choices) {
		setChoices(next);
		try {
			localStorage.setItem(storageKey, JSON.stringify(next));
			setUnsaved(false);
		} catch {
			setUnsaved(true);
		}
	}
	const style: CSSProperties = { ...choices, lineHeight: 1.4 };
	return { choices, apply, style, unsaved, reset: () => apply(defaults) };
}
