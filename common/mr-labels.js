(() => {
  'use strict';

  const DevHelper = globalThis.DevHelper;
  if (DevHelper.mrLabels) return;

  const normalize = DevHelper.normalize;

  function normalizeProject(value) {
    return normalize(value).replace(/^https?:\/\/[^/]+/, '').replace(/^\/+|\/+$/g, '');
  }

  function parseRules(rules) {
    return (Array.isArray(rules) ? rules : [])
      .map((rule) => ({
        project: normalizeProject(rule && rule.project),
        label: normalize(rule && rule.label),
        area: normalize(rule && rule.area)
      }))
      .filter((rule) => rule.project && rule.label);
  }

  function projectLabels(rules) {
    return unique(rules.map((rule) => rule.label));
  }

  function ruleFor(rules, project) {
    const path = normalizeProject(project);
    if (!path) return null;
    let best = null;
    for (const rule of rules) {
      if (path !== rule.project && !path.startsWith(rule.project + '/')) continue;
      if (!best || rule.project.length > best.project.length) best = rule;
    }
    return best;
  }

  function unique(values) {
    return Array.from(new Set(values));
  }

  function check({ urls, labels, rules }) {
    const result = { missing: [], mrProjects: [], labelProjects: [], extra: [], mismatch: false };
    if (!rules.length) return result;

    const own = new Set((labels || []).map(normalize));
    const knownLabels = new Set(projectLabels(rules));
    const matched = (urls || []).map((url) => ({
      ref: DevHelper.mrLinks.ref(url),
      rule: ruleFor(rules, DevHelper.mrLinks.project(url))
    }));
    const known = matched.filter((mr) => mr.rule);

    const missing = new Map();
    known.forEach(({ ref, rule }) => {
      [rule.label, rule.area].filter(Boolean).forEach((label) => {
        if (own.has(label)) return;
        if (!missing.has(label)) missing.set(label, []);
        if (!missing.get(label).includes(ref)) missing.get(label).push(ref);
      });
    });
    result.missing = Array.from(missing, ([label, refs]) => ({ label, refs }));

    const mrProjects = unique(known.map((mr) => mr.rule.label));
    if (mrProjects.length > 1) result.mrProjects = mrProjects;

    const labelProjects = Array.from(own).filter((label) => knownLabels.has(label));
    if (labelProjects.length > 1) result.labelProjects = labelProjects;

    if (matched.length && known.length === matched.length) {
      result.extra = labelProjects.filter((label) => !mrProjects.includes(label));
    }

    result.mismatch = !!(result.missing.length || result.mrProjects.length || result.labelProjects.length);
    return result;
  }

  DevHelper.mrLabels = { parseRules, projectLabels, ruleFor, check };
})();
