import Polymarket from "public/assets/icons/polymarket.svg";
import { Bulletin } from "web3/queries/getPolymarketBulletins";
import { yellow500 } from "constant/styles/colors";
import styled from "styled-components";
import { addOpacityToHsl } from "helpers/util/addOpacityToHsl";
import { format } from "date-fns";
import Pin from "public/assets/icons/pin.svg";
import type {
  PolymarketV2FieldChange,
  PolymarketV2RuleUpdate,
} from "lib/polymarket-v2-rule-updates";
import { diffWords } from "lib/text-diff";
import { Linkified, TextDiff } from "./TextDiff";

export const BulletinList = ({ bulletins }: { bulletins: Bulletin[] }) => (
  <BulletinWrapper>
    {bulletins.map((bulletin, index) => (
      <div key={index}>
        <BulletinHeader>
          <LeftSection>
            <ImageWrapper>
              <Polymarket />
            </ImageWrapper>
            <BulletinTitle>Additional context | Polymarket</BulletinTitle>
            <BulletinDate>
              {format(new Date(bulletin.timestamp * 1000), "yyyy-MM-dd HH:mm")}
            </BulletinDate>
          </LeftSection>
          <Pin />
        </BulletinHeader>
        {bulletin.v2 ? (
          <V2RuleUpdate update={bulletin.v2} raw={bulletin.update} />
        ) : (
          <BulletinText>{bulletin.update}</BulletinText>
        )}
        {index < bulletins.length - 1 && <BulletinSeparator />}
      </div>
    ))}
  </BulletinWrapper>
);

// V2 updates replace the whole rules JSON, so show what changed rather than
// the JSON itself. Unreadable updates, and changes the readable form cannot
// show, are shown exactly as published.
function V2RuleUpdate({
  update,
  raw,
}: {
  update: PolymarketV2RuleUpdate;
  raw: string;
}) {
  if (update.status === "unreadable")
    return (
      <>
        <BulletinNote>
          This update could not be read as Polymarket rules and is shown as
          published.
        </BulletinNote>
        <BulletinText>{raw}</BulletinText>
      </>
    );

  if (update.status === "unverified")
    return (
      <>
        <BulletinNote>
          An earlier update could not be read, so this update cannot be compared
          with the previous rules. Its contents are shown in full.
        </BulletinNote>
        {update.title && <FieldText label="Title" value={update.title} />}
        {update.description && (
          <FieldText label="Description" value={update.description} />
        )}
        {update.resolution && (
          <FieldText label="Resolution data" value={update.resolution} />
        )}
        {update.productSpec && (
          <FieldText label="Product specification" value={update.productSpec} />
        )}
        {update.unshownFields && (
          <Published fields={update.unshownFields} raw={raw} />
        )}
      </>
    );

  const { description, title, resolution, productSpec, unshownFields } = update;
  const changed =
    description.kind !== "unchanged" ||
    title ||
    resolution ||
    productSpec ||
    unshownFields;
  return (
    <>
      {title && <FieldChange label="Title" change={title} />}
      {resolution && <FieldChange label="Outcomes" change={resolution} />}
      {productSpec && (
        <FieldChange label="Product specification" change={productSpec} />
      )}
      {description.kind === "edited" && (
        <>
          <BulletinNote>
            Polymarket edited the description. Removed text is struck through
            and added text is highlighted.
          </BulletinNote>
          <TextDiff segments={description.diff} collapse />
        </>
      )}
      {description.kind === "appended" && (
        <BulletinText>
          <Linkified text={description.addendum} />
        </BulletinText>
      )}
      {description.kind === "edited" && description.addendum && (
        <>
          <BulletinNote>Added at the end of the description:</BulletinNote>
          <BulletinText>
            <Linkified text={description.addendum} />
          </BulletinText>
        </>
      )}
      {unshownFields && <Published fields={unshownFields} raw={raw} />}
      {!changed && (
        <BulletinNote>This update did not change the rules.</BulletinNote>
      )}
    </>
  );
}

function FieldChange({
  label,
  change,
}: {
  label: string;
  change: PolymarketV2FieldChange;
}) {
  return (
    <BulletinNote as="div">
      <strong>{label} changed:</strong>
      <TextDiff segments={diffWords(change.previous, change.next)} />
    </BulletinNote>
  );
}

function Published({ fields, raw }: { fields: string[]; raw: string }) {
  return (
    <>
      <BulletinNote>
        This update also changed <strong>{fields.join(", ")}</strong>, which
        can&apos;t be shown as a readable change. The update is shown as
        published:
      </BulletinNote>
      <BulletinText>{raw}</BulletinText>
    </>
  );
}

function FieldText({ label, value }: { label: string; value: string }) {
  return (
    <BulletinText>
      <strong>{label}:</strong> {value}
    </BulletinText>
  );
}

const ImageWrapper = styled.div`
  width: 20px;
  height: 20px;
  margin-top: 5px;
  border-radius: 50%;
  background: var(--grey-100);
`;

const BulletinWrapper = styled.div`
  background-color: ${addOpacityToHsl(yellow500, 0.15)};
  border-radius: 5px;
  padding: 15px;
  margin-bottom: 20px;
`;

const BulletinHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

const LeftSection = styled.div`
  display: flex;
  align-items: center;
`;

const BulletinTitle = styled.h4`
  margin: 0;
  margin-left: 10px;
  font-weight: bold;
`;

const BulletinDate = styled.div`
  color: #6c757d;
  margin-left: 10px;
`;

const BulletinText = styled.p`
  margin-top: 10px;
  white-space: pre-wrap;
`;

const BulletinNote = styled.p`
  margin-top: 10px;
  font: var(--text-sm);
  color: var(--grey-800);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;

const BulletinSeparator = styled.div`
  height: 10px;
`;
