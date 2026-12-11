"use client";

import { LeftOutlined, RightOutlined } from "@ant-design/icons";
import { useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Col,
  Empty,
  List,
  Row,
  Select,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import { Calendar } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { useTRPC } from "~/trpc/react";

interface CalendarEvent {
  id: string;
  type: "quiz" | "workshop" | "assignment" | "session";
  title: string;
  courseTitle: string;
  courseSlug: string | null;
  date: string;
  time: string | null;
  meta: string | null;
  href: string | null;
}

const TYPE_META: Record<
  CalendarEvent["type"],
  { label: string; color: string; dot: string }
> = {
  quiz: { label: "Quiz", color: "blue", dot: "blue" },
  workshop: { label: "Workshop", color: "purple", dot: "purple" },
  assignment: { label: "Assignment", color: "gold", dot: "gold" },
  session: { label: "Session", color: "green", dot: "green" },
};

/** Short month names (Jan, Feb, …) for the accessible header select. */
const MONTH_OPTIONS = Array.from({ length: 12 }, (_, index) => ({
  value: index + 1,
  label: dayjs().month(index).format("MMM"),
}));

/** Same 20-year window antd's built-in year select uses. */
function yearOptions(year: number) {
  const start = year - 10;
  return Array.from({ length: 20 }, (_, index) => ({
    value: start + index,
    label: String(start + index),
  }));
}

export function CalendarView() {
  const trpc = useTRPC();
  const [current, setCurrent] = useState<Dayjs>(() => dayjs());
  const [selected, setSelected] = useState<Dayjs>(() => dayjs());

  // Fetch a little beyond the visible month so leading/trailing cells from
  // adjacent months still show their events.
  const from = current.startOf("month").subtract(7, "day");
  const to = current.endOf("month").add(7, "day");

  const { data, isPending } = useQuery(
    trpc.dashboard.getCalendarEvents.queryOptions({
      from: from.toISOString(),
      to: to.toISOString(),
    }),
  );

  const events = useMemo<CalendarEvent[]>(() => data?.events ?? [], [data]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of events) {
      const existing = map.get(event.date);
      if (existing) {
        existing.push(event);
      } else {
        map.set(event.date, [event]);
      }
    }
    return map;
  }, [events]);

  const selectedKey = selected.format("YYYY-MM-DD");
  const selectedEvents = eventsByDate.get(selectedKey) ?? [];

  return (
    <>
      {/* Raw h1 (not Typography.Title) so the page has a level-one heading
          without the 38px Title size; matches the dashboard page pattern. */}
      <h1 style={{ marginBottom: 24, fontSize: 30, fontWeight: 600 }}>
        Calendar
      </h1>

      <Row gutter={[24, 24]}>
        <Col xs={24} lg={17}>
          <Card>
            <Spin spinning={isPending}>
              <Calendar
                defaultValue={dayjs()}
                // Custom header: antd's built-in year/month selects render
                // no accessible name (TECH_DEBT §16). These controls carry
                // aria-labels; the date/month/year mode radios of the
                // default header are dropped — this calendar is date-only.
                headerRender={({ value, onChange }) => (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                      padding: "0 4px 12px",
                    }}
                  >
                    <Button
                      aria-label="Previous month"
                      icon={<LeftOutlined />}
                      onClick={() => onChange(value.subtract(1, "month"))}
                    />
                    <Button onClick={() => onChange(dayjs())}>Today</Button>
                    <Button
                      aria-label="Next month"
                      icon={<RightOutlined />}
                      onClick={() => onChange(value.add(1, "month"))}
                    />
                    <Select
                      aria-label="Month"
                      value={value.month() + 1}
                      options={MONTH_OPTIONS}
                      onChange={(month) => onChange(value.month(month - 1))}
                      popupMatchSelectWidth={false}
                    />
                    <Select
                      aria-label="Year"
                      value={value.year()}
                      options={yearOptions(value.year())}
                      onChange={(year) => onChange(value.year(year))}
                      popupMatchSelectWidth={false}
                    />
                  </div>
                )}
                onPanelChange={(date) => setCurrent(date)}
                onSelect={(date) => setSelected(date)}
                cellRender={(date, info) => {
                  const dayEvents =
                    eventsByDate.get(date.format("YYYY-MM-DD")) ?? [];
                  if (dayEvents.length === 0) {
                    return info.originNode;
                  }
                  return (
                    <div>
                      {info.originNode}
                      <Tooltip
                        title={dayEvents
                          .map((event) =>
                            event.time
                              ? `${event.time} — ${event.title}`
                              : `${event.meta ?? event.type} — ${event.title}`,
                          )
                          .join("\n")}
                        overlayStyle={{ whiteSpace: "pre-line" }}
                      >
                        <Space size={2} style={{ marginTop: 4 }} wrap>
                          {dayEvents.slice(0, 5).map((event) => (
                            <Badge
                              key={event.id}
                              color={TYPE_META[event.type].dot}
                              title={`${TYPE_META[event.type].label}: ${event.title}`}
                            />
                          ))}
                          {dayEvents.length > 5 && (
                            <Typography.Text
                              type="secondary"
                              style={{ fontSize: 12 }}
                            >
                              +{dayEvents.length - 5}
                            </Typography.Text>
                          )}
                        </Space>
                      </Tooltip>
                    </div>
                  );
                }}
              />
            </Spin>
          </Card>
        </Col>

        <Col xs={24} lg={7}>
          {/* Legend lives in the card body, not the header `extra`: in the
              narrow lg column the tags wrap and squeeze the title to zero
              width. */}
          <Card title={`Agenda — ${selected.format("MMM D, YYYY")}`}>
            <Space size={4} wrap style={{ marginBottom: 12 }}>
              {(Object.keys(TYPE_META) as CalendarEvent["type"][]).map(
                (type) => (
                  <Tag color={TYPE_META[type].color} key={type}>
                    {TYPE_META[type].label}
                  </Tag>
                ),
              )}
            </Space>
            {selectedEvents.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="Nothing on this day"
              />
            ) : (
              <List
                dataSource={selectedEvents}
                renderItem={(event) => (
                  <List.Item>
                    <List.Item.Meta
                      title={
                        <Space size={8} wrap>
                          <Tag color={TYPE_META[event.type].color}>
                            {TYPE_META[event.type].label}
                          </Tag>
                          {event.href ? (
                            <Link href={event.href}>{event.title}</Link>
                          ) : (
                            <span>{event.title}</span>
                          )}
                        </Space>
                      }
                      description={
                        <Typography.Text type="secondary">
                          {event.courseTitle}
                          {event.time ? ` · ${event.time}` : ""}
                          {event.meta ? ` · ${event.meta}` : ""}
                        </Typography.Text>
                      }
                    />
                  </List.Item>
                )}
              />
            )}
          </Card>
        </Col>
      </Row>
    </>
  );
}
