import {
  claimDailyAnnouncement, getDailyBoard, getDailyMap, getGains, getPastDaily, getRecommendations,
} from "@/lib/queries";
import { addDays, dayKey } from "@/lib/daily";
import { md, postChannel, type Embed, type Message } from "@/lib/discord/api";
import { dailyEmbed, dailyResultEmbed, gainsEmbed, picksEmbed } from "@/lib/discord/embeds";
import { findPlayer, unknownPlayer } from "@/lib/discord/profile";

/** The map of the day and map picks, as commands and as the daily post. */

/** /daily: today's map and its board so far. */
export async function dailyReply(): Promise<Message> {
  const daily = await getDailyMap();
  if (!daily) return { content: "The bank has no maps yet." };
  const board = await getDailyBoard(daily.day, daily.map.entryId, 5);
  return { embeds: [dailyEmbed(daily.day, daily.map, board)] };
}

/** /recommend: the maps that would raise a player's level most. */
export async function recommendReply(name: string): Promise<Message> {
  if (!name) return { content: "Give an osu! name: `/recommend player:<name>`" };
  const user = await findPlayer(name);
  if (!user) return { content: unknownPlayer(name) };
  if (user.bannedAt) return { content: "**" + md(user.username) + "** isn't being tracked." };

  const picks = await getGains(user.id, 0, 5);
  if (picks.length) return { embeds: [gainsEmbed(user, picks)] };
  const { target, maps } = await getRecommendations(user.id, 0, 5);
  if (!maps.length) return { content: "Nothing left to recommend for **" + md(user.username) + "**." };
  return { embeds: [picksEmbed(user, target.stars, maps)] };
}

/** How long after midnight UTC yesterday's result is posted, so late scores are in. */
const SETTLE_MS = 10 * 60 * 1000;

/**
 * Posts how yesterday's map of the day ended, with today's map, once a day.
 * Goes to the daily channel, or the records channel without one. Never throws.
 */
export async function announceDaily(now = new Date()): Promise<void> {
  const channel = process.env.DISCORD_DAILY_CHANNEL_ID || process.env.DISCORD_RECORDS_CHANNEL_ID;
  if (!channel || !process.env.DISCORD_BOT_TOKEN) return;
  const today = dayKey(now);
  if (now.getTime() - Date.parse(today + "T00:00:00Z") < SETTLE_MS) return;
  const yesterday = addDays(today, -1);
  try {
    if (!(await claimDailyAnnouncement(yesterday))) return;
    const [past, daily] = await Promise.all([getPastDaily(yesterday), getDailyMap(today)]);
    const embeds: Embed[] = [];
    if (past) {
      const result = dailyResultEmbed(past.day, past.map, await getDailyBoard(past.day, past.map.entryId));
      if (result) embeds.push(result);
    }
    if (daily) {
      embeds.push(dailyEmbed(daily.day, daily.map, await getDailyBoard(daily.day, daily.map.entryId, 5)));
    }
    if (embeds.length) await postChannel(channel, { embeds });
  } catch (e) {
    console.error("discord: daily post failed: " + (e instanceof Error ? e.message : String(e)));
  }
}
