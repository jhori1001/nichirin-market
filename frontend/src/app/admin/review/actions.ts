"use server";

// 管理画面（/admin/review）のボタンから呼ぶ書き込み処理。
//
// どちらの操作も、根拠を raw に残す（resolve_by_image.py / manual_exclude.py と同じやり方）。
// そうしておけば、何を・いつ・なぜ決めたかが DB だけで追える。

import { revalidatePath } from "next/cache";
import { query } from "@/lib/db";

/** この無信号採用（SILENT_DEFAULT）は見た目のとおり合っている、と確認する。 */
export async function confirmListing(formData: FormData): Promise<void> {
  const id = Number(formData.get("id"));
  if (!Number.isFinite(id)) return;

  await query(
    `update sale_listings
        set raw = coalesce(raw, '{}'::jsonb)
                   || jsonb_build_object(
                        'admin_review',
                        jsonb_build_object('confirmed', true, 'at', now()::text)
                      )
      where id = $1`,
    [id],
  );

  revalidatePath("/admin/review");
}

/** 取り違えだったので、manual_exclude.py と同じ形で除外する（毎晩の rejudge でも戻らない）。 */
export async function excludeListing(formData: FormData): Promise<void> {
  const id = Number(formData.get("id"));
  if (!Number.isFinite(id)) return;

  const noteInput = String(formData.get("note") ?? "").trim();
  const note = noteInput || "管理画面で確認し、取り違えと判断して除外";

  await query(
    `update sale_listings
        set is_adopted = false,
            exclusion_reason = 'manual',
            raw = coalesce(raw, '{}'::jsonb)
                  || jsonb_build_object('manual_exclude', jsonb_build_object('note', $2))
      where id = $1`,
    [id, note],
  );

  revalidatePath("/admin/review");
}
