# Flowhawk deploy check

A GitHub Action that waits after a deploy for [Flowhawk](https://flowhawk.dev)'s verdict on it, writes the verdict into the job summary, and fails the job when the release made a business flow or the service worse.

Flowhawk judges each deploy from what it observed: the business flows through the service before and after, the service's own errors and p95, and errors new in the release. The verdict is one of **healthy**, **regressed**, **not enough traffic** or **replaced quickly**. It is the same verdict Flowhawk posts on the pull request and to Slack, and that the `check_release` MCP tool gives a coding agent.

## Use it

Run it in the job that deploys, after the deploy step:

```yaml
- name: Deploy
  run: ./deploy.sh

- name: Check the deploy in Flowhawk
  uses: flowhawk-dev/deploy-check@v1
  with:
    api-key: ${{ secrets.FLOWHAWK_API_KEY }}
    service: checkout
```

Create the key in Flowhawk under **Settings > API keys**: a REST API key with the **viewer** role. It can only read.

The deploy shows up once the new version sends traffic with its `service.version`. By default the Action looks for the commit being built (`github.sha`); a service that reports the short commit id is found too. If your service reports a release name instead, pass it as `version`.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `api-key` | required | A Flowhawk REST API key with the viewer role, from a secret |
| `service` | required | The service that was deployed, as it reports itself in `service.name` |
| `version` | `github.sha` | The version that was deployed, as the service reports it in `service.version` |
| `wait` | `first` | `first` stops at the first reading, about ten minutes after the new version starts serving. `final` waits for the final verdict, half an hour after the deploy |
| `timeout-minutes` | `20` | How long to wait before giving up. Running out of time is a warning, never a failure |
| `fail-on-regression` | `true` | Fail the job when the verdict is regressed |
| `api-url` | `https://api.flowhawk.dev` | Your Flowhawk API, if you run Flowhawk in your own cloud |

Waiting uses runner minutes. With `wait: first` a check usually takes 10 to 15 minutes; `final` takes about 30.

## Outputs

`status` (`healthy`, `regressed`, `no_data`, `superseded`, `too_early`, or `not_seen`), `final` (`true` once the verdict won't change), `headline` (the verdict in one sentence) and `link` (the deploy in Flowhawk).

```yaml
- id: flowhawk
  uses: flowhawk-dev/deploy-check@v1
  with:
    api-key: ${{ secrets.FLOWHAWK_API_KEY }}
    service: checkout
    fail-on-regression: false

- if: steps.flowhawk.outputs.status == 'regressed'
  run: ./rollback.sh
```

## Badge

Show that your deploys are checked:

[![Deploys checked by Flowhawk](https://flowhawk.dev/badge/deploy-check.svg)](https://flowhawk.dev/integrations/deploy-check-github-action)

```markdown
[![Deploys checked by Flowhawk](https://flowhawk.dev/badge/deploy-check.svg)](https://flowhawk.dev/integrations/deploy-check-github-action)
```

The badge is a fixed picture and shows no verdict. The full guide is at [flowhawk.dev/integrations/deploy-check-github-action](https://flowhawk.dev/integrations/deploy-check-github-action).

## Privacy

The Action sends the service name, the version and your key to your Flowhawk API, and nothing else. It reads the verdict and writes it to the job's summary and outputs.

## Licence

Apache 2.0.
