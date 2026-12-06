/*
 * VoiceTime, a Vencord plugin
 * Copyright (c) 2026 lucas.vmm
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import * as DataStore from "@api/DataStore";
import { classNameFactory } from "@utils/css";
import definePlugin from "@utils/types";
import { RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, GuildStore, Menu, Modal, openModal, SelectedChannelStore, useEffect, useState } from "@webpack/common";

export const AUTHOR = { name: "lucas.vmm", id: 418195992605884427n };

const KEY = "VoiceTime_v1";
const TICK_MS = 15_000;
const cl = classNameFactory("vc-vt-");

interface Data {
    /** "YYYY-MM-DD" -> guildId ("dm" for calls outside servers) -> ms */
    days: Record<string, Record<string, number>>;
    /** channelId -> ms */
    channels: Record<string, number>;
}

let data: Data = { days: {}, channels: {} };
let lastTick = 0;
let timer: ReturnType<typeof setInterval> | undefined;

const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function fmt(ms: number) {
    const m = Math.floor(ms / 60_000);
    const h = Math.floor(m / 60);
    return h ? `${h}h ${m % 60}m` : `${m}m`;
}

async function tick() {
    const now = Date.now();
    const elapsed = Math.min(now - lastTick, TICK_MS * 2);
    lastTick = now;

    const channelId = SelectedChannelStore.getVoiceChannelId();
    if (!channelId) return;
    const guildId = ChannelStore.getChannel(channelId)?.guild_id ?? "dm";

    const today = (data.days[dayKey()] ??= {});
    today[guildId] = (today[guildId] ?? 0) + elapsed;
    data.channels[channelId] = (data.channels[channelId] ?? 0) + elapsed;
    await DataStore.set(KEY, data);
}

function sumDays(days: number) {
    let total = 0;
    for (let i = 0; i < days; i++) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        total += Object.values(data.days[dayKey(d)] ?? {}).reduce((a, b) => a + b, 0);
    }
    return total;
}

function totalsByGuild() {
    const totals: Record<string, number> = {};
    for (const day of Object.values(data.days))
        for (const [g, ms] of Object.entries(day)) totals[g] = (totals[g] ?? 0) + ms;
    return Object.entries(totals).sort((a, b) => b[1] - a[1]);
}

function Top({ title, rows }: { title: string; rows: [string, number][]; }) {
    const max = rows[0]?.[1] ?? 1;
    return (
        <section className={cl("section")}>
            <h3 className={cl("title")}>{title}</h3>
            {rows.length === 0 && <p className={cl("note")}>Nothing yet. Join a call!</p>}
            {rows.map(([name, ms]) => (
                <div key={name} className={cl("row")}>
                    <span className={cl("name")}>{name}</span>
                    <div className={cl("track")}><div className={cl("fill")} style={{ width: `${(ms / max) * 100}%` }} /></div>
                    <span className={cl("value")}>{fmt(ms)}</span>
                </div>
            ))}
        </section>
    );
}

function VoiceTimeModal({ modalProps }: { modalProps: RenderModalProps; }) {
    const [, refresh] = useState(0);
    useEffect(() => {
        const id = setInterval(() => refresh(n => n + 1), TICK_MS);
        return () => clearInterval(id);
    }, []);

    const last14 = Array.from({ length: 14 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() - (13 - i));
        return [d, Object.values(data.days[dayKey(d)] ?? {}).reduce((a, b) => a + b, 0)] as const;
    });
    const maxDay = Math.max(1, ...last14.map(([, ms]) => ms));
    const allTime = totalsByGuild().reduce((a, [, ms]) => a + ms, 0);

    const guildRows = totalsByGuild().slice(0, 5).map(([g, ms]) => [g === "dm" ? "Direct calls" : GuildStore.getGuild(g)?.name ?? "Left server", ms] as [string, number]);
    const channelRows = Object.entries(data.channels).sort((a, b) => b[1] - a[1]).slice(0, 5)
        .map(([c, ms]) => [ChannelStore.getChannel(c)?.name ?? "Unknown channel", ms] as [string, number]);

    return (
        <Modal {...modalProps} size="md" title="Voice Time" subtitle="Time you spent in voice calls, counted on this computer."
            actions={[{ text: "Close", variant: "primary", onClick: modalProps.onClose }]}>
            <div className={cl("content")}>
                <div className={cl("stats")}>
                    {([["Today", sumDays(1)], ["Last 7 days", sumDays(7)], ["Last 30 days", sumDays(30)], ["All time", allTime]] as const).map(([label, ms]) => (
                        <div key={label} className={cl("stat")}>
                            <span className={cl("stat-value")}>{fmt(ms)}</span>
                            <span className={cl("stat-label")}>{label}</span>
                        </div>
                    ))}
                </div>
                <section className={cl("section")}>
                    <h3 className={cl("title")}>Last 14 days</h3>
                    <div className={cl("chart")}>
                        {last14.map(([d, ms]) => (
                            <div key={dayKey(d)} className={cl("col")} title={`${d.toLocaleDateString()}: ${fmt(ms)}`}>
                                <div className={cl("bar")} style={{ height: `${(ms / maxDay) * 100}%` }} />
                                <span className={cl("day")}>{d.getDate()}</span>
                            </div>
                        ))}
                    </div>
                </section>
                <Top title="Top servers" rows={guildRows} />
                <Top title="Top channels" rows={channelRows} />
            </div>
        </Modal>
    );
}

export const openVoiceTime = () => openModal(props => <VoiceTimeModal modalProps={props} />);

const patch: NavContextMenuPatchCallback = children => {
    children.push(<Menu.MenuItem id="vc-voice-time" label="Voice Time" action={openVoiceTime} />);
};

export default definePlugin({
    name: "VoiceTime",
    description: "Counts how long you spend in voice calls per day, server and channel, with a 14-day chart. Open it with /voicetime.",
    tags: ["Voice", "Utility"],
    authors: [AUTHOR],
    searchTerms: ["voice", "call", "time", "stats", "statistics"],

    contextMenus: { "guild-context": patch },
    toolboxActions: { "Voice Time": openVoiceTime },
    commands: [{
        name: "voicetime",
        description: "Show how long you've spent in voice calls",
        execute: () => { openVoiceTime(); }
    }],

    async start() {
        data = (await DataStore.get<Data>(KEY)) ?? { days: {}, channels: {} };
        lastTick = Date.now();
        timer = setInterval(() => void tick(), TICK_MS);
    },

    stop() {
        clearInterval(timer);
    }
});
