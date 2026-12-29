infographic relation-dagre-flow-lr-compact-card
data
  title Событийная архитектура обработки заказов
  desc Изолированный контур приёма, проверки, расчёта баланса и отгрузки
  nodes
    - id gateway
      label API-шлюз
      desc Терминация TLS, лимиты запросов и проверка схемы входа
    - id queue
      label Шина событий
      desc Партиционированный журнал с порядком по ключу клиента
    - id billing
      label Сервис расчётов
      desc Идемпотентный резерв средств и проводка двойной записи
    - id warehouse
      label Служба комплектации
      desc Резерв остатков на складе и выпуск накладной перевозчика
    - id audit
      label Хранилище аудита
      desc Неизменяемый журнал операций и витрина операционных метрик
  relations
    - from gateway
      to queue
      label проверенное событие
    - from queue
      to billing
      label резерв оплаты
    - from queue
      to audit
      label исходный конверт
    - from billing
      to warehouse
      label оплата подтверждена
    - from warehouse
      to audit
      label статус отгрузки
