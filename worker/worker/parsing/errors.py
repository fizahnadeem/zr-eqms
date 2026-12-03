class ParseError(Exception):
    """A file that cannot be processed. code is shown to the uploader and stored on the version; it never
    contains file content. All parse errors are permanent: retrying the same bytes gives the same answer."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code
