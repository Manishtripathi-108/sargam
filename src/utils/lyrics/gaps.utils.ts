import type { LyricsLine } from '../../types/core/lyrics.model';

const MIN_GAP_MS = 4_000;

/**
 * Mark pauses between vocals before attaching any line-indexed annotations.
 * A timestamped blank can mark a release when the preceding line has no end.
 * Overlapping lines stay active through the latest supplied end.
 *
 * @example
 * markInstrumentalGaps([{ text: 'Hi', timing: { start_ms: 0, end_ms: 900 } },
 *     { text: 'Bye', timing: { start_ms: 6000 } }]); // ♪ from 900 to 6000 ms
 */
export function markInstrumentalGaps(lines: readonly LyricsLine[]): readonly LyricsLine[] {
    const result: LyricsLine[] = [];
    let previous = -1;
    let lastEnd = 0;
    let hasVocal = false;
    let open = false;
    let blank: number | undefined;
    for (const line of lines) {
        const start = line.timing?.start_ms;
        // Do not insert guesses into untimed or out-of-order documents.
        if (start === undefined || start < previous) return lines;
        previous = start;
        if (line.role === 'instrumental' || /^[♪♫]+$/u.test(line.text.trim())) {
            hasVocal = false;
            open = false;
            blank = undefined;
        } else if (!line.text.trim()) {
            if (hasVocal && blank === undefined) blank = result.length;
        } else {
            const cue = blank === undefined ? undefined : result[blank].timing;
            const from = cue?.start_ms ?? lastEnd;
            const to = cue?.end_ms ?? start;
            if (hasVocal && (!open || cue) && from >= lastEnd && to <= start && to - from >= MIN_GAP_MS) {
                const marker: LyricsLine = { text: '♪', role: 'instrumental', timing: { start_ms: from, end_ms: to } };
                if (blank === undefined) result.push(marker);
                else result[blank] = marker;
            }
            blank = undefined;
            hasVocal = true;
            // A closed backing line cannot establish when an open lead finished, or vice versa.
            open = (!cue && open) || line.timing?.end_ms === undefined;
            lastEnd = Math.max(lastEnd, line.timing?.end_ms ?? start);
            for (const span of line.spans ?? []) lastEnd = Math.max(lastEnd, span.timing.end_ms ?? 0);
        }
        result.push(line);
    }
    return result;
}
