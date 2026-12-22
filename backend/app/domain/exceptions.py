from app.domain.status import RequestStatus


class InvalidTransition(Exception):
    """Недопустимый переход статуса. HTTP-слой отдаёт его как 409."""

    def __init__(self, current: RequestStatus, target: RequestStatus) -> None:
        self.current = current
        self.target = target
        super().__init__(
            f"Нельзя перевести обращение из статуса {current.value} в {target.value}"
        )
