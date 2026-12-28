import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CircleCheck, Download, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/crm-rules";
import { requestStatusLabel } from "@/lib/requests";
import {
  getMethodistRequests,
  registerTrainingRequest,
  trainingRequestScan,
} from "@/lib/requests.functions";
import { saveFile } from "./proposal-actions";
import { useCrm } from "./store";

function Heading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
    </div>
  );
}
function EmptyBox({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty-state">
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  );
}

/** Окно методиста: заявки всех договоров без цен — компания, программа, количество, статус и скан. */
export function RequestsWindow() {
  const { data, refresh: refreshCrm } = useCrm();
  const queryClient = useQueryClient();
  const list = useServerFn(getMethodistRequests);
  const register = useServerFn(registerTrainingRequest);
  const scan = useServerFn(trainingRequestScan);
  const query = useQuery({ queryKey: ["methodist-requests"], queryFn: () => list() });
  const [reg, setReg] = useState<{ id: string; number: string; year: string } | null>(null);
  const role = data?.roles.find((role) => role.user_id === data.userId)?.role;
  const allowed = role === "methodist" || role === "leader" || role === "admin";
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["methodist-requests"] });
  const fail = (error: Error) => toast.error(friendlyError(error), { duration: 9000 });
  const registerMutation = useMutation({
    mutationFn: (input: { id: string; number: string; year: number }) =>
      register({ data: { id: input.id, reg_number: input.number, reg_year: input.year } }),
    onSuccess: () => {
      refresh();
      void refreshCrm("requests");
      setReg(null);
      toast.success("Заявка зарегистрирована");
    },
    onError: fail,
  });
  const scanMutation = useMutation({
    mutationFn: (fileId: string) => scan({ data: { file_id: fileId } }),
    onSuccess: (result) => void saveFile(result.url, result.name),
    onError: fail,
  });
  if (!allowed)
    return (
      <>
        <Heading title="Заявки на обучение" subtitle="Раздел методиста" />
        <EmptyBox
          title="Недостаточно прав"
          text="Заявки в этом разделе видит методист, руководитель или администратор."
        />
      </>
    );
  const rows = query.data ?? [];
  return (
    <>
      <Heading
        title="Заявки на обучение"
        subtitle={`${rows.length} заявок · регистрация и сканы без цен`}
      />
      {query.isPending ? (
        <p className="form-notice">Загрузка…</p>
      ) : rows.length === 0 ? (
        <EmptyBox title="Заявок нет" text="Отправленные заявки появятся здесь." />
      ) : (
        <div className="table-wrap">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Компания</th>
                <th>Программа</th>
                <th>Слушателей</th>
                <th>Статус</th>
                <th>Скан</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const regFor = reg && reg.id === row.id ? reg : null;
                return (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.company}</strong>
                    </td>
                    <td>{row.program_name}</td>
                    <td>{row.learners_count}</td>
                    <td>
                      <span className="status-badge">{requestStatusLabel(row.status)}</span>
                    </td>
                    <td>
                      {row.scan_file_id ? (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={scanMutation.isPending}
                          onClick={() => scanMutation.mutate(row.scan_file_id as string)}
                        >
                          <Download />
                          {row.scan_name ?? "Скан"}
                        </Button>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {row.status === "submitted" &&
                        (regFor ? (
                          <div className="flex gap-2 items-center">
                            <input
                              className="field-input"
                              placeholder="Рег. номер"
                              value={regFor.number}
                              onChange={(event) =>
                                setReg({ ...regFor, number: event.target.value })
                              }
                            />
                            <input
                              className="field-input"
                              type="number"
                              placeholder="Год"
                              value={regFor.year}
                              onChange={(event) => setReg({ ...regFor, year: event.target.value })}
                            />
                            <Button
                              size="sm"
                              disabled={
                                registerMutation.isPending || !regFor.number.trim() || !regFor.year
                              }
                              onClick={() =>
                                registerMutation.mutate({
                                  id: row.id,
                                  number: regFor.number.trim(),
                                  year: Number(regFor.year),
                                })
                              }
                            >
                              {registerMutation.isPending ? (
                                <LoaderCircle className="animate-spin" />
                              ) : (
                                <CircleCheck />
                              )}
                              Зарегистрировать
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setReg(null)}>
                              Отмена
                            </Button>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setReg({
                                id: row.id,
                                number: "",
                                year: String(new Date().getFullYear()),
                              })
                            }
                          >
                            <CircleCheck />
                            Зарегистрировать
                          </Button>
                        ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="form-notice">
        Регистрация возможна только для отправленных заявок; рег-номер и год обязательны. Цены и
        суммы в этом разделе не показываются.
      </p>
    </>
  );
}
