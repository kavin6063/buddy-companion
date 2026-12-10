"""Entry point for the frozen sidecar (PyInstaller runs a script, not `-m buddy.main`)."""

from buddy.main import main

if __name__ == "__main__":
    main()
