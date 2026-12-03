import ipaddress
import socket
from urllib.parse import urljoin, urlsplit


class UnsafeURLError(ValueError):
    pass


def validate_public_url(url: str) -> str:
    try:
        parsed = urlsplit(url.strip())
        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
            raise UnsafeURLError("Only public http:// and https:// URLs are allowed.")
        if parsed.username or parsed.password:
            raise UnsafeURLError("URLs containing credentials are not allowed.")
        host = parsed.hostname.rstrip(".").lower()
        if host == "localhost" or host.endswith(".localhost") or host.endswith(".local"):
            raise UnsafeURLError("Local and private network URLs are blocked.")
        try:
            addresses = [ipaddress.ip_address(host)]
        except ValueError:
            try:
                addresses = [ipaddress.ip_address(item[4][0]) for item in socket.getaddrinfo(host, None)]
            except socket.gaierror as exc:
                raise UnsafeURLError("The URL host could not be resolved.") from exc
        if not addresses or any(
            not address.is_global or address.is_private or address.is_loopback or address.is_link_local
            for address in addresses
        ):
            raise UnsafeURLError("Local and private network URLs are blocked.")
        return url.strip()
    except ValueError as exc:
        if isinstance(exc, UnsafeURLError):
            raise
        raise UnsafeURLError("Enter a valid http:// or https:// URL.") from exc


def checked_redirect(current_url: str, location: str) -> str:
    return validate_public_url(urljoin(current_url, location))

