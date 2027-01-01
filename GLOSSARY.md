# Artiflow

Artiflow gives coding agents and people a place to publish what they make, so that anyone can open it from a link.

## Language

**Artifact**:
Something an agent or a person made and published to Artiflow, such as a web page, a visualization, an image, or a video. It is one file or a folder of files.
_Avoid_: Document, project, upload

**Artifact Link**:
The unguessable address of an artifact's Artiflow page, which shows the latest revision with its title, date, and history. Holding the link is what grants permission to open the artifact.
_Avoid_: Share link, public URL

**Content Link**:
The address of the artifact alone, with no Artiflow page around it, for full-window viewing and for embedding in other tools.
_Avoid_: Raw link, file URL

**Revision**:
One immutable published state of an artifact's files. An artifact starts with one revision and can gain more, while its title, tags, and source belong to the artifact as a whole. The **latest revision** is the one with the highest number, and all others are **earlier revisions**.
_Avoid_: Version, overwrite

**Source**:
The optional record of where an artifact came from, such as a repository, branch, and folder name. Only the owner can see it, and can correct the repository.
_Avoid_: Project, workspace

**Tag**:
A word the owner attaches to an artifact to find it later. Only the owner can see it.
_Avoid_: Label, category

**Owner**:
The one person who runs an Artiflow installation and can publish, list, and delete its artifacts.
_Avoid_: User, account, admin

**Owner Secret**:
The secret the owner chooses for an installation and uses to sign in to it in a browser. It is never given to a CLI or an agent.
_Avoid_: Password, API key

**CLI Token**:
The credential that one CLI receives after the owner approves it in a browser. The owner can cancel each one separately.
_Avoid_: Owner secret, API key, session

**Publish**:
To create a new artifact, or to add a revision to an artifact that is named explicitly.
_Avoid_: Push, upload, deploy

**Remove**:
To take away an earlier revision for good, while the artifact and its link stay. The latest revision cannot be removed on its own.
_Avoid_: Delete, which is for a whole artifact

**Release**:
A numbered state of Artiflow itself that people can install. It covers both the CLI and the server.
_Avoid_: Publish, revision

**Artiflow Skill**:
The instructions that teach a coding agent to use Artiflow when the owner asks it to. It never makes an agent publish on its own initiative.
_Avoid_: Plugin, automatic publisher
