import { existsSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { explicitId, nonEmpty, parseJson, REQUIRED_APP_ROOTS, WORKER_SERVICE_NAMES } from './staging-manifest-schema.mjs';

export function appProjectRoots(rootDirectory, errors) {
  const appsDirectory = resolve(rootDirectory, 'apps');
  try {
    const names = readdirSync(appsDirectory)
      .filter((name) => statSync(resolve(appsDirectory, name)).isDirectory())
      .sort();
    const expected = [...REQUIRED_APP_ROOTS].sort();
    if (JSON.stringify(names) !== JSON.stringify(expected)) {
      errors.push(`Expected exactly these Nx application roots: ${expected.join(', ')}`);
    }
  } catch (error) {
    errors.push(`Cannot inspect Nx application roots: ${error.message}`);
  }
}

function configuredBindings(config) {
  return {
    d1: config.d1_databases ?? [],
    emailSend: config.send_email ?? [],
    durableObjects: config.durable_objects?.bindings ?? [],
    queueProducers: config.queues?.producers ?? [],
    queueConsumers: config.queues?.consumers ?? [],
    ai: config.ai?.binding ?? null,
  };
}

export function configuredRoutes(config, serviceName, errors = []) {
  const routes = [];
  const addRoute = (value, label) => {
    const pattern = typeof value === 'string' ? value : value?.pattern;
    if (!nonEmpty(pattern)) {
      errors.push(`${serviceName} Wrangler ${label} must be a route pattern or an object with a pattern`);
      return;
    }
    routes.push(pattern);
  };

  if (config.route !== undefined) addRoute(config.route, 'route');
  if (config.routes !== undefined) {
    if (!Array.isArray(config.routes)) {
      errors.push(`${serviceName} Wrangler routes must be an array`);
    } else {
      config.routes.forEach((route, index) => addRoute(route, `routes[${index}]`));
    }
  }
  return [...new Set(routes)];
}

export function checkResourceConfiguration(manifest, configs, errors, mode) {
  for (const resource of manifest.resources ?? []) {
    const worker = manifest.workers?.find((entry) => entry.serviceName === resource.workerService);
    const config = worker ? configs.get(worker.serviceName) : null;
    const bindings = config ? configuredBindings(config) : null;
    const planned = resource.status === 'planned';

    if (planned && resource.resourceId !== null) {
      errors.push(`${resource.binding} is planned but already has a resource ID`);
    }
    if (resource.status === 'enabled' && resource.kind === 'd1' && !explicitId(resource.resourceId)) {
      errors.push(`${resource.binding} is enabled without an explicit resource ID`);
    }
    if (!worker || !bindings) {
      if (resource.status === 'enabled') {
        errors.push(`${resource.binding} has no configured owner Worker`);
      }
      continue;
    }

    let configured = false;
    if (resource.kind === 'd1') {
      const binding = bindings.d1.find((entry) => entry.binding === resource.binding);
      configured = Boolean(binding);
      if (binding && (!explicitId(binding.database_id) || binding.database_id !== resource.resourceId)) {
        errors.push(`${resource.binding} Wrangler binding must contain the approved database_id`);
      }
    } else if (resource.kind === 'email_send_binding') {
      const binding = bindings.emailSend.find((entry) => entry.name === resource.binding);
      configured = Boolean(binding);
      if (binding) {
        const senders = binding.allowed_sender_addresses;
        if ('allowed_destination_addresses' in binding || 'destination_address' in binding) {
          errors.push(`${resource.binding} must not impose an unapproved recipient restriction`);
        }
        if (!Array.isArray(senders) || senders.length !== 1 || senders[0] !== manifest.task2Staging?.emailSender || config.vars?.AUTH_EMAIL_FROM !== senders?.[0]) {
          errors.push(`${resource.binding} must allow only the Task 2 sender address`);
        }
      }
    } else if (resource.kind === 'durable_object_namespace') {
      const binding = bindings.durableObjects.find((entry) => entry.name === resource.binding);
      configured = Boolean(binding);
      if (binding && (!nonEmpty(resource.className) || binding.class_name !== resource.className)) {
        errors.push(`${resource.binding} must match its approved Durable Object class`);
      }
    } else if (resource.kind === 'queue_producer') {
      const binding = bindings.queueProducers.find((entry) => entry.binding === resource.binding);
      configured = Boolean(binding);
      if (binding && binding.queue !== resource.name) {
        errors.push(`${resource.binding} Wrangler queue name does not match the manifest`);
      }
    } else if (resource.kind === 'queue_dead_letter') {
      configured = bindings.queueConsumers.some((entry) => entry.dead_letter_queue === resource.name);
    }

    if (planned && configured) {
      errors.push(`${resource.binding} is still planned but is present in a Wrangler config`);
    }
    if (resource.status === 'enabled' && !configured && mode !== 'check') {
      errors.push(`${resource.binding} is enabled but absent from its Wrangler config`);
    }
  }
}

export function checkWorkerConfigs(manifest, rootDirectory, configs, errors, mode) {
  const serviceNames = (manifest.workers ?? []).map((worker) => worker.serviceName);
  if (JSON.stringify(serviceNames) !== JSON.stringify(WORKER_SERVICE_NAMES)) {
    errors.push('Only the approved dashboard, API, and public Workers may be scaffolded for staging');
  }

  for (const worker of manifest.workers ?? []) {
    const baseConfigPath = resolve(rootDirectory, worker.configPath ?? '');
    const generatedConfigPath = resolve(dirname(baseConfigPath), 'wrangler.staging.generated.jsonc');
    const configPath = ['preflight', 'deploy-ready', 'deploy'].includes(mode) && existsSync(generatedConfigPath)
      ? generatedConfigPath
      : baseConfigPath;
    const config = parseJson(configPath, errors);
    if (!config) continue;
    configs.set(worker.serviceName, config);

    if (config.name !== worker.serviceName) {
      errors.push(`${worker.serviceName} Wrangler config has a mismatched name`);
    }
    if (config.main !== worker.entrypoint) {
      errors.push(`${worker.serviceName} Wrangler main does not match the manifest`);
    }
    if (config.workers_dev !== false) {
      errors.push(`${worker.serviceName} must keep workers_dev disabled`);
    }

    const localEntryPath = resolve(rootDirectory, worker.entrypointPath ?? '');
    try {
      statSync(localEntryPath);
    } catch {
      errors.push(`${worker.serviceName} entrypoint is missing: ${worker.entrypointPath}`);
    }

    const configuredRoutePatterns = configuredRoutes(config, worker.serviceName, errors);
    const expectedRoute = worker.route ?? null;
    const hasGeneratedRoutes = configPath === generatedConfigPath;
    const approvedRoutes = worker.serviceName === 'djaveb-api-staging'
      ? (manifest.deployment?.routes ?? []).filter((route) => route.startsWith(`${manifest.task2Staging?.hostname}/api/`)
        || route.startsWith(`${manifest.task2Staging?.publicHostname}/api/`))
      : [expectedRoute].filter(Boolean);
    if ((hasGeneratedRoutes || configuredRoutePatterns.length > 0)
        && JSON.stringify([...configuredRoutePatterns].sort()) !== JSON.stringify([...approvedRoutes].sort())) {
      errors.push(`${worker.serviceName} route(s) must exactly match its approved manifest route set`);
    }
    for (const configuredRoute of configuredRoutePatterns) {
      if (!(manifest.deployment?.routes ?? []).includes(configuredRoute)) {
        errors.push(`${worker.serviceName} route is missing from the approved route list`);
      }
    }

    if (hasGeneratedRoutes && worker.serviceName === 'djaveb-dashboard-staging') {
      const customDomain = config.routes?.find((route) => route?.pattern === expectedRoute);
      if (customDomain?.custom_domain !== true || 'zone_id' in (customDomain ?? {})) {
        errors.push('Dashboard staging hostname must be configured as a Cloudflare Custom Domain');
      }
    }
    if (hasGeneratedRoutes && worker.serviceName === 'djaveb-public-staging') {
      const customDomain = config.routes?.find((route) => route?.pattern === expectedRoute);
      if (customDomain?.custom_domain !== true || 'zone_id' in (customDomain ?? {})) {
        errors.push('Public demo hostname must be configured as a Cloudflare Custom Domain');
      }
    }
    if (hasGeneratedRoutes && worker.serviceName === 'djaveb-api-staging') {
      const apiRoutes = config.routes?.filter((route) => approvedRoutes.includes(route?.pattern));
      if (apiRoutes?.length !== approvedRoutes.length || apiRoutes.some((route) =>
        route?.custom_domain === true || route?.zone_id !== manifest.task2Staging?.zoneId)) {
        errors.push('API staging and public demo ingress must use only the approved zone-scoped API paths');
      }
    }

    if (worker.routeTemplate === '${STAGING_HOSTNAME}' && worker.serviceName !== 'djaveb-dashboard-staging') {
      errors.push(`${worker.serviceName} has a mismatched route template`);
    }
    if (worker.routeTemplate === '${STAGING_HOSTNAME}/api/*' && worker.serviceName !== 'djaveb-api-staging') {
      errors.push(`${worker.serviceName} has a mismatched route template`);
    }
    if (worker.routeTemplate === '${PUBLIC_HOSTNAME}' && worker.serviceName !== 'djaveb-public-staging') {
      errors.push(`${worker.serviceName} has a mismatched public route template`);
    }
  }

  if (['deploy-ready', 'deploy'].includes(mode)) {
    const api = manifest.workers?.find((worker) => worker.serviceName === 'djaveb-api-staging');
    const apiConfig = api ? configs.get(api.serviceName) : null;
    const bootstrapPath = api ? resolve(dirname(resolve(rootDirectory, api.configPath)), 'wrangler.staging.bootstrap.generated.jsonc') : null;
    if (!bootstrapPath || !existsSync(bootstrapPath)) {
      errors.push('API bootstrap Wrangler config is required for the no-route first deployment');
    } else {
      const bootstrap = parseJson(bootstrapPath, errors);
      if (bootstrap) {
        if (bootstrap.name !== api?.serviceName || bootstrap.main !== api?.entrypoint || bootstrap.workers_dev !== false) {
          errors.push('API bootstrap config must match the staging API Worker and keep workers.dev disabled');
        }
        if (configuredRoutes(bootstrap, api.serviceName, errors).length > 0) {
          errors.push('API bootstrap config must not attach ingress before the dashboard Custom Domain exists');
        }
        if (JSON.stringify(bootstrap.d1_databases ?? []) !== JSON.stringify(apiConfig?.d1_databases ?? []) ||
            JSON.stringify(bootstrap.send_email ?? []) !== JSON.stringify(apiConfig?.send_email ?? []) ||
            JSON.stringify(bootstrap.secrets ?? {}) !== JSON.stringify(apiConfig?.secrets ?? {}) ||
            JSON.stringify(bootstrap.durable_objects ?? {}) !== JSON.stringify(apiConfig?.durable_objects ?? {}) ||
            JSON.stringify(bootstrap.queues ?? {}) !== JSON.stringify(apiConfig?.queues ?? {}) ||
            JSON.stringify(bootstrap.vars ?? {}) !== JSON.stringify(apiConfig?.vars ?? {})) {
          errors.push('API bootstrap and routed config must share the same approved runtime bindings and secrets');
        }
      }
    }
  }

  const dashboard = manifest.workers?.find((worker) => worker.serviceName === 'djaveb-dashboard-staging');
  const dashboardConfig = dashboard ? configs.get(dashboard.serviceName) : null;
  const apiService = dashboardConfig?.services?.filter((service) => service.binding === 'API') ?? [];
  if (apiService.length !== 1 || apiService[0].service !== 'djaveb-api-staging') {
    errors.push('Dashboard server auth must use the named Hono API service binding');
  }

  return configs;
}
