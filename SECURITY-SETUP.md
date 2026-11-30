# Settings Steve applies by hand

The token used to change this repository cannot administer settings. Each call to create a ruleset, turn on secret scanning, or turn on Dependabot returned HTTP 403. Nothing below is active until you turn it on.

Do this while signed in as the owner of stevel4857/phoenix.

## 1. Code security

Open https://github.com/stevel4857/phoenix/settings/security_analysis

Turn these on:

1. Dependabot alerts
2. Dependabot security updates
3. Secret scanning
4. Push protection

`.github/dependabot.yml` is already in the repository. After Dependabot is on, it can open pull requests for GitHub Actions and npm.

## 2. Branch ruleset

Open https://github.com/stevel4857/phoenix/settings/rules

Choose New ruleset, then New branch ruleset.

Or send this JSON with an admin token. Do not put the token in the repository or in a pull request.

```
POST https://api.github.com/repos/stevel4857/phoenix/rulesets
```

```json
{
  "name": "Protect fork branches",
  "target": "branch",
  "enforcement": "active",
  "conditions": {
    "ref_name": {
      "include": [
        "refs/heads/main",
        "refs/heads/cursor/visual-edit-live-preview-77a3"
      ],
      "exclude": []
    }
  },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": false,
        "do_not_enforce_on_create": false,
        "required_status_checks": [
          { "context": "windows-test" }
        ]
      }
    }
  ]
}
```

In the website form, the same choices are:

- Ruleset name: Protect fork branches
- Enforcement: Active
- Target branches: main, and cursor/visual-edit-live-preview-77a3
- Restrict deletions
- Block force pushes
- Require a pull request before merging
- Require status checks to pass: windows-test

`windows-test` is the job name from Windows try-it installer. It appears after that workflow has run once on the branch.

## 3. Tag ruleset

Open https://github.com/stevel4857/phoenix/settings/rules/new?target=tag

Tags named visual-edit-windows-* must not be deleted or moved. Only a repository admin, or GitHub Actions (so the release job can create the tag), may create them. Other workflows in this repository do not have permission to publish releases.

```
POST https://api.github.com/repos/stevel4857/phoenix/rulesets
```

```json
{
  "name": "Protect Windows release tags",
  "target": "tag",
  "enforcement": "active",
  "bypass_actors": [
    {
      "actor_id": 5,
      "actor_type": "RepositoryRole",
      "bypass_mode": "always"
    },
    {
      "actor_id": 15368,
      "actor_type": "Integration",
      "bypass_mode": "always"
    }
  ],
  "conditions": {
    "ref_name": {
      "include": ["refs/tags/visual-edit-windows-*"],
      "exclude": []
    }
  },
  "rules": [
    { "type": "deletion" },
    { "type": "update" },
    { "type": "creation" }
  ]
}
```

Actor 5 is the repository admin role. Actor 15368 is GitHub Actions. The release job is the only workflow here with permission to write contents, which is what creates the tag.

In the website form:

- Ruleset name: Protect Windows release tags
- Target: Tag
- Tag name pattern: visual-edit-windows-*
- Restrict creations, updates, and deletions
- Bypass list: Repository admin, and GitHub Actions
