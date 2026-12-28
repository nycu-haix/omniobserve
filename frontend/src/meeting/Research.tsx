import { X } from "lucide-react";
import { useState } from "react";
import { IdeaBlockItem } from "../components/private-board/IdeaBlockItem";
import { buildIdeaBlockChatMessage } from "../lib/chatMessages";
import type { IdeaBlock } from "../types";
import { Phrases } from "./CaptionBox";
import { Icon } from "./Elements";
import type { Features, Session } from "./session";
import type { Phrase } from "./transcript";

function Notes({ s, share }: { s: Session; share: boolean }) {
	const [blocks, set] = useState<IdeaBlock[]>([]);
	const [text, edit] = useState("");
	function change(id: string, patch: Partial<IdeaBlock>) {
		set(list => list.map(b => (b.id === id ? { ...b, ...patch } : b)));
	}
	return (
		<>
			<h3>個人想法</h3>
			<form
				onSubmit={e => {
					e.preventDefault();
					if (!text.trim()) return;
					set(list => [...list, { id: crypto.randomUUID(), summary: text.trim().slice(0, 20), aiSummary: text.trim(), status: "ready" }]);
					edit("");
				}}
			>
				<textarea placeholder="輸入想法" maxLength={1500} value={text} onChange={e => edit(e.target.value)} />
				<button disabled={!text.trim()}>新增</button>
			</form>
			{blocks.map(b => (
				<IdeaBlockItem
					key={b.id}
					block={b}
					isHighlighted={false}
					onToggle={() => change(b.id, { expanded: !b.expanded })}
					onSave={change}
					onDelete={id => change(id, { isDeleted: true })}
					onRestore={id => change(id, { isDeleted: false })}
					currentPhase="group"
					canShareToChat={share && s.state.permissions.chat}
					onShareToChat={block => s.send("chat", { text: buildIdeaBlockChatMessage(block) })}
					showSimilarityCue={false}
				/>
			))}
		</>
	);
}
export default function Research({ features, s, open, close, ...cc }: { features: Features; s: Session; open: boolean; close: () => void; lines: Phrase[]; captions: boolean; enable: () => void }) {
	return (
		<aside className="panel meet-dark" style={{ display: open ? "flex" : "none" }} aria-label="筆記">
			<header>
				筆記
				<Icon label="關閉筆記" onClick={close}>
					<X />
				</Icon>
			</header>
			<div className="scroll">
				{features.notes && <Notes s={s} share={features.shareIdeas} />}
				{features.transcript && (
					<>
						<h3>字幕逐字稿</h3>
						{!cc.captions && (
							<button className="action" onClick={cc.enable}>
								開啟字幕（伺服器辨識）
							</button>
						)}
						<Phrases lines={cc.lines} self={s.state.id} />
					</>
				)}
			</div>
		</aside>
	);
}
