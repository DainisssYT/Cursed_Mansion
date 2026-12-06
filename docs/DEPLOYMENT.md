# GitHub Pages Deployment

## Workflow

The `.github/workflows/deploy.yml` workflow builds the Vite app, uploads `dist/` as a Pages artifact, and deploys it to the `github-pages` environment.

The first job uses `actions/configure-pages@v5` with `pages: read` to validate the existing Pages site before it wastes time on the app build. The deploy job receives only `pages: write` and `id-token: write`.

## One-time repository setup

A repository administrator or maintainer must do this once:

1. Open [Repository Settings → Pages](https://github.com/DainisssYT/Cursed_Mansion/settings/pages).
2. Under **Build and deployment**, choose **GitHub Actions** as the Source.
3. Save the setting.
4. Open Actions and rerun **Deploy The Mansion to GitHub Pages**, or push a new commit to `main`.

The default `GITHUB_TOKEN` can read an existing Pages configuration and deploy, but it cannot create the Pages site when it does not exist. Automated site creation would require a separately stored PAT or GitHub App token with elevated repository permissions; this project intentionally does not store such a token.

## Private repository compatibility

- GitHub Free: Pages is available only for public repositories.
- GitHub Pro, Team, and Enterprise: Pages can be used from private repositories.
- A Pages site built from a private repository is still publicly accessible by default. Private site publishing requires GitHub Enterprise Cloud.

The source repository's visibility is never changed by the deployment workflow.

## Expected URL

https://dainisssyt.github.io/Cursed_Mansion/
