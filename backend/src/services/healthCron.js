import cron from 'node-cron';

const DEFAULT_SCHEDULE = '*/3 * * * *';

let healthCronTask = null;

export function getHealthCronUrl(port) {
  const configured = (process.env.HEALTH_CRON_URL || '').trim();
  if (configured) {
    return configured.endsWith('/api/health')
      ? configured
      : `${configured.replace(/\/+$/, '')}/api/health`;
  }

  const renderUrl = (process.env.RENDER_EXTERNAL_URL || '').trim();
  if (renderUrl) {
    return `${renderUrl.replace(/\/+$/, '')}/api/health`;
  }

  return `http://127.0.0.1:${port}/api/health`;
}

export async function pingHealthEndpoint(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { 'User-Agent': 'MailSprint-HealthCron/1.0' },
    });
    if (!res.ok) {
      console.warn(`[health-cron] ${url} responded with status ${res.status}`);
      return { ok: false, status: res.status };
    }
    const data = await res.json().catch(() => null);
    console.log(
      `[health-cron] OK ${res.status} db=${data?.dbState || 'unknown'} (${new Date().toISOString()})`
    );
    return { ok: true, status: res.status, dbState: data?.dbState };
  } catch (err) {
    console.error(`[health-cron] Failed to reach ${url}: ${err?.message || err}`);
    return { ok: false, error: err?.message || String(err) };
  } finally {
    clearTimeout(timeout);
  }
}

export function startHealthCron(port) {
  if (process.env.HEALTH_CRON_ENABLED === 'false') {
    console.log('[health-cron] Disabled via HEALTH_CRON_ENABLED=false');
    return null;
  }

  if (healthCronTask) {
    return healthCronTask;
  }

  const schedule = (process.env.HEALTH_CRON_SCHEDULE || DEFAULT_SCHEDULE).trim();
  if (!cron.validate(schedule)) {
    console.error(`[health-cron] Invalid cron expression "${schedule}". Falling back to "${DEFAULT_SCHEDULE}".`);
  }
  const activeSchedule = cron.validate(schedule) ? schedule : DEFAULT_SCHEDULE;
  const targetUrl = getHealthCronUrl(port);

  healthCronTask = cron.schedule(activeSchedule, () => {
    pingHealthEndpoint(targetUrl);
  });

  console.log(`[health-cron] Scheduled (${activeSchedule}) -> ${targetUrl}`);
  return healthCronTask;
}

export function stopHealthCron() {
  if (healthCronTask) {
    healthCronTask.stop();
    healthCronTask = null;
  }
}
