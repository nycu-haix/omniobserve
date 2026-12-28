import "./caption-style.css";
import { captionFields, type useCaptionStyle } from "./useCaptionStyle";

export function CaptionSettings({ preferences }: { preferences: ReturnType<typeof useCaptionStyle> }) {
	const { choices, apply, style, unsaved } = preferences;
	return (
		<div className="caption-style">
			<div className="row">
				<h3>自訂字幕</h3>
				<button type="button" onClick={preferences.reset}>
					重設
				</button>
			</div>
			<div className="caption-preview" aria-label="字幕預覽" role="group">
				<span style={style}>大家聽得到嗎？</span>
			</div>
			<div className="caption-fields">
				{captionFields.map(({ key, label, options }) => (
					<label key={key}>
						{label}
						<select value={choices[key]} onChange={event => apply({ ...choices, [key]: event.target.value })}>
							{options.map(([name, value]) => (
								<option key={value} value={value}>
									{name}
								</option>
							))}
						</select>
					</label>
				))}
			</div>
			{unsaved && <p role="status">無法儲存偏好，這次會議仍會套用。</p>}
		</div>
	);
}
