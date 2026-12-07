# EZgit

**GitHub, made easier.**

EZgit is a beginner-friendly visual GitHub desktop application that
provides a simpler interface for working with GitHub projects.

## Current status

-   **Windows desktop app:** Run EZgit locally to use the desktop
    application and its GitHub account connection.
-   **Website version:** The website interface is available, but GitHub
    account sign-in and connected-account features are not currently
    working on the deployed website.
-   **For now:** Use the locally running desktop app whenever you need
    to connect your GitHub account.

Website: https://z1stea.github.io/EZgit/

## Requirements

-   [Node.js](https://nodejs.org/) (includes npm)
-   Windows, if you want to run the Electron desktop app

## Getting started

1.  Download or clone the EZgit project.

2.  Open the project folder in Visual Studio Code.

3.  Open the VS Code terminal or PowerShell in that folder.

4.  Install the dependencies:

    ``` powershell
    npm install
    ```

Run `npm install` the first time you set up the project, or whenever its
dependencies change.

## Run the desktop app

The desktop app is the recommended way to use EZgit and connect your
GitHub account locally.

``` powershell
npm run desktop:dev
```

This starts the local Vite development server and opens EZgit in
Electron. Keep the terminal open while using the app. Press `Ctrl + C`
in the terminal to stop it.

### Connect your GitHub account

1.  Start the desktop app with `npm run desktop:dev`.
2.  Open the GitHub connection or profile menu.
3.  Follow the sign-in instructions displayed by EZgit.

**Important:** GitHub account sign-in is currently supported in the
locally running Electron desktop app. The deployed GitHub Pages website
does not yet have a working GitHub sign-in flow. Use the desktop app
locally for GitHub account features.

## Run the website locally

To preview the website version in your browser:

``` powershell
npm run start
```

Open the local address printed by Vite. It is usually:

``` text
http://localhost:5173/
```

The website interface works, but its GitHub account connection is not
currently configured.

## Build the Windows installer

To create a Windows installer (`.exe`):

``` powershell
npm run package:win
```

After a successful build, find the installer in the `release` folder.
Its filename should be similar to:

``` text
EZgit Setup 0.3.0.exe
```

The filename changes when the project version is updated.

## Useful commands

  Command                 Purpose
  ----------------------- ------------------------------------------
  `npm install`           Install project dependencies
  `npm run desktop:dev`   Run the local Electron desktop app
  `npm run start`         Run the website locally in a browser
  `npm run build`         Build the website into the `dist` folder
  `npm run package:win`   Build the Windows installer

## Notes

-   Run commands from the EZgit project folder (the folder containing
    `package.json`).
-   Do not open `index.html` directly from File Explorer. Use the
    commands above.
-   The desktop app and deployed website currently have different GitHub
    authentication capabilities.
-   The Windows installer is currently unsigned, so Windows may show a
    security warning during installation.

## Version

Current project version: **0.3.0**
