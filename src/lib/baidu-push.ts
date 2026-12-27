/**
 * 百度链接主动推送 (主动收录)
 * 文档: https://ziyuan.baidu.com/linksubmit/
 *
 * 使用方式:
 *   - 首次提交: npx tsx scripts/baidu-push.ts
 *   - 定时推送: GET /api/baidu-push，请求头 Authorization: Bearer <CRON_SECRET>
 */

const BAIDU_PUSH_URL = "http://data.zz.baidu.com";

interface PushResult {
  success: number;
  remain: number;
}

/**
 * 向百度主动推送 URL
 */
export async function pushUrlsToBaidu(
  site: string,
  token: string,
  urls: string[]
): Promise<PushResult> {
  const apiUrl = `${BAIDU_PUSH_URL}/urls?site=${encodeURIComponent(site)}&token=${token}`;

  const body = urls.join("\n");

  const response = await fetch(apiUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body,
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`Baidu push failed: HTTP ${response.status} ${response.statusText}`);
  }

  const result = await response.json();

  if (result.error) {
    throw new Error(`Baidu push error: ${result.message}`);
  }

  return {
    success: result.success ?? 0,
    remain: result.remain ?? 0,
  };
}

/**
 * 获取所有需要推送的 URL 列表 (对应 sitemap 内容)
 */
export function getAllSiteUrls(baseUrl: string): string[] {
  // FAQ 已改为首页抽屉，无独立静态页面；当前仅首页需要推送
  return [baseUrl];
}
