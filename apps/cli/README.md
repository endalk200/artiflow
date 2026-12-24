# Artiflow CLI

Publish a file or folder to your own [Artiflow](https://github.com/endalk200/artiflow), and get a link that anyone can open.

You need Node.js 22.19 or later, and an Artiflow server. To install a server, read the [project README](https://github.com/endalk200/artiflow#install-artiflow).

```sh
npm install --global artiflow
artiflow auth login https://artiflow.example.com
artiflow publish report.html
```

To show new content at the link that you already shared, publish a revision:

```sh
artiflow publish report.html --artifact https://artiflow.example.com/a/STAjsfv4nTAogDL36YoI3jAe
```

Run `artiflow --help` to see every command.
